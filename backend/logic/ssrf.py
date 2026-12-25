import asyncio
import contextlib
import errno
import ipaddress
import re
import socket
import threading
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

import requests

_thread_local = threading.local()
_orig_getaddrinfo = socket.getaddrinfo

_BLOCKED_HOSTNAMES = frozenset({"localhost", "metadata.google.internal", "instance-data"})
_BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".arpa", ".corp", ".home")
_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")
_NAT64_NET = ipaddress.ip_network("64:ff9b::/96")
_NAT64_LOCAL_NET = ipaddress.ip_network("64:ff9b:1::/48")
_NUMERIC_IPV4_PART_RE = re.compile(r"^(?:0x[0-9a-f]+|\d+)$", re.IGNORECASE)


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False

    # SEC-2026-059 & R3-M09-013: Desenvolver IPv4-mapped IPv6 y bloquear NAT64 global/local + 6to4/Teredo privados.
    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj in _NAT64_NET or ip_obj in _NAT64_LOCAL_NET:
            return False
        if ip_obj.ipv4_mapped is not None:
            ip_obj = ip_obj.ipv4_mapped
        elif ip_obj.sixtofour is not None:
            if not _is_public_ip(str(ip_obj.sixtofour)):
                return False
        elif ip_obj.teredo is not None:
            if not _is_public_ip(str(ip_obj.teredo[0])) or not _is_public_ip(str(ip_obj.teredo[1])):
                return False

    if (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    ):
        return False
    if isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in _CGNAT_NET:
        return False
    return True


def _pinned_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    pinned: Optional[Dict[str, str]] = getattr(_thread_local, "pinned_hosts", None)
    if pinned and isinstance(host, str):
        key = host.lower().strip("[]")
        if key in pinned:
            ip_str = pinned[key]
            return _orig_getaddrinfo(ip_str, port, family, type, proto, flags)
    return _orig_getaddrinfo(host, port, family, type, proto, flags)


socket.getaddrinfo = _pinned_getaddrinfo


@contextlib.contextmanager
def _pin_host_ip(hostname: str, ip_str: str):
    prev = getattr(_thread_local, "pinned_hosts", None)
    new_map = dict(prev) if prev else {}
    new_map[hostname.lower().strip("[]")] = ip_str
    _thread_local.pinned_hosts = new_map
    try:
        yield
    finally:
        _thread_local.pinned_hosts = prev


def resolve_and_validate_public_ips(hostname: str) -> List[str]:
    clean_host = (hostname or "").strip().strip("[]").lower()
    if not clean_host or clean_host in _BLOCKED_HOSTNAMES or clean_host.endswith(_BLOCKED_SUFFIXES):
        raise ValueError(f"Hostname bloqueado por política SSRF: {clean_host}")

    infos = _orig_getaddrinfo(clean_host, None, proto=socket.IPPROTO_TCP)
    ips: List[str] = []
    for info in infos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        ip_str = sockaddr[0].split("%")[0]
        if not _is_public_ip(ip_str):
            raise ValueError(f"IP no pública resuelta para {clean_host}: {ip_str}")
        if ip_str not in ips:
            ips.append(ip_str)

    if not ips:
        raise ValueError(f"No se pudo resolver ninguna IP pública para {clean_host}")
    # R3-M09-013: Priorizar IPv4 para evitar ENETUNREACH en hosts con salida IPv4-only
    ipv4_ips = [ip for ip in ips if "." in ip]
    ipv6_ips = [ip for ip in ips if ":" in ip]
    return ipv4_ips + ipv6_ips


def _is_blocked_numeric_ipv4(host: str) -> bool:
    """Detecta formas IPv4 enteras, hex, octales o abreviadas (127.1, 0x7f.0.0.1, 2130706433)."""
    if re.fullmatch(r"\d+", host) or re.fullmatch(r"0x[0-9a-f]+", host, re.IGNORECASE):
        return True
    parts = host.split(".")
    if parts and all(_NUMERIC_IPV4_PART_RE.match(p) for p in parts):
        if len(parts) != 4:
            return True
        parsed_parts: List[int] = []
        for p in parts:
            try:
                if p.lower().startswith("0x"):
                    val = int(p, 16)
                elif len(p) > 1 and p.startswith("0"):
                    val = int(p, 8)
                else:
                    val = int(p, 10)
            except ValueError:
                return True
            if val < 0 or val > 255:
                return True
            parsed_parts.append(val)
        return not _is_public_ip(".".join(str(x) for x in parsed_parts))
    return False


def is_safe_public_url(url: str, resolve_dns: bool = False) -> bool:
    if not url or not isinstance(url, str):
        return False
    cleaned = url.strip()
    if not cleaned or len(cleaned) > 2048 or any(ord(c) < 32 for c in cleaned):
        return False
    if cleaned.startswith("//") or cleaned.startswith("/\\") or cleaned.startswith("\\"):
        return False

    try:
        parsed = urllib.parse.urlparse(cleaned)
    except Exception:
        return False

    if parsed.scheme not in ("http", "https"):
        return False
    if parsed.username or parsed.password:
        return False

    host = (parsed.hostname or "").lower()
    if not host or "." not in host:
        return False
    if host in _BLOCKED_HOSTNAMES or host.endswith(_BLOCKED_SUFFIXES):
        return False
    if _is_blocked_numeric_ipv4(host):
        return False

    try:
        ip_obj = ipaddress.ip_address(host.strip("[]"))
        if not _is_public_ip(str(ip_obj)):
            return False
    except ValueError:
        pass

    if resolve_dns:
        try:
            resolve_and_validate_public_ips(host)
        except Exception:
            return False

    return True


def safe_http_get(
    url: str,
    headers: Optional[Dict[str, str]] = None,
    timeout: Tuple[int, int] = (5, 15),
    max_bytes: int = 10 * 1024 * 1024,
    max_redirects: int = 3,
) -> requests.Response:
    """Ejecuta GET HTTP seguro contra SSRF, DNS Rebinding (IP pinning) y descargas ilimitadas."""
    current_url = url
    for _ in range(max_redirects + 1):
        if not is_safe_public_url(current_url, resolve_dns=False):
            raise ValueError(f"URL bloqueada por política SSRF: {current_url}")

        parsed = urllib.parse.urlparse(current_url)
        host = parsed.hostname or ""
        public_ips = resolve_and_validate_public_ips(host)
        resp = None
        last_net_err: Optional[Exception] = None
        for pinned_ip in public_ips:
            try:
                with _pin_host_ip(host, pinned_ip):
                    resp = requests.get(
                        current_url,
                        headers=headers,
                        timeout=timeout,
                        allow_redirects=False,
                        stream=True,
                        verify=True,
                    )
                break
            except (requests.exceptions.ConnectionError, OSError) as net_err:
                last_net_err = net_err
                if getattr(net_err, "errno", None) == errno.ENETUNREACH or "Network is unreachable" in str(net_err):
                    continue
                raise
        if resp is None:
            raise last_net_err or ConnectionError(f"No se pudo conectar a {host}")

        if resp.is_redirect or resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("Location")
            resp.close()
            if not location:
                raise ValueError("Redirección HTTP sin cabecera Location")
            current_url = urllib.parse.urljoin(current_url, location)
            continue

        content_len = resp.headers.get("Content-Length")
        if content_len and content_len.isdigit() and int(content_len) > max_bytes:
            resp.close()
            raise ValueError(f"Respuesta HTTP excede tamaño máximo permitido ({max_bytes} bytes)")

        chunks = []
        total = 0
        try:
            for chunk in resp.iter_content(chunk_size=65536):
                if not chunk:
                    continue
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError(f"Cuerpo de respuesta HTTP excede {max_bytes} bytes")
                chunks.append(chunk)
            resp._content = b"".join(chunks)
        finally:
            resp.close()
        return resp

    raise ValueError(f"Demasiadas redirecciones HTTP (máximo {max_redirects})")


def _build_pinned_httpx_url(parsed: urllib.parse.ParseResult, pinned_ip: str) -> Tuple[str, str]:
    """Reemplaza el host de la URL por la IP pública fijada preservando puerto, ruta y Host original."""
    ip_obj = ipaddress.ip_address(pinned_ip)
    host_part = f"[{pinned_ip}]" if isinstance(ip_obj, ipaddress.IPv6Address) else pinned_ip
    netloc = f"{host_part}:{parsed.port}" if parsed.port else host_part
    pinned_url = urllib.parse.urlunparse(parsed._replace(netloc=netloc))
    return pinned_url, parsed.netloc


async def async_safe_http_request(
    client: Any,
    method: str,
    url: str,
    headers: Optional[Dict[str, str]] = None,
    max_redirects: int = 3,
    max_bytes: int = 10 * 1024 * 1024,
    allow_unpinned_client: bool = False,
    **kwargs: Any,
) -> Any:
    """Ejecuta peticiones HTTP asíncronas con pinning IP anti-DNS-Rebinding y tope max_bytes (fail-closed)."""
    import httpx

    current_url = url
    req_kwargs = dict(kwargs)
    is_httpx_client = isinstance(client, httpx.AsyncClient)
    if not is_httpx_client and not allow_unpinned_client:
        raise TypeError("async_safe_http_request requiere httpx.AsyncClient para garantizar IP pinning anti-SSRF.")

    for _ in range(max_redirects + 1):
        if not is_safe_public_url(current_url, resolve_dns=False):
            raise ValueError(f"URL bloqueada por política SSRF: {current_url}")

        parsed = urllib.parse.urlparse(current_url)
        host = parsed.hostname or ""
        public_ips = await asyncio.to_thread(resolve_and_validate_public_ips, host)

        upper = method.upper()
        if is_httpx_client:
            resp = None
            last_net_err: Optional[Exception] = None
            for pinned_ip in public_ips:
                pinned_url, orig_netloc = _build_pinned_httpx_url(parsed, pinned_ip)
                merged_headers = dict(headers or {})
                if not any(k.lower() == "host" for k in merged_headers):
                    merged_headers["Host"] = orig_netloc
                extensions = dict(req_kwargs.get("extensions", {}) or {})
                if parsed.scheme == "https" and host:
                    extensions.setdefault("sni_hostname", host)
                clean_req_kwargs = {k: v for k, v in req_kwargs.items() if k != "extensions"}
                req = client.build_request(
                    upper,
                    pinned_url,
                    headers=merged_headers,
                    extensions=extensions,
                    **clean_req_kwargs,
                )
                try:
                    resp = await client.send(req, stream=True, follow_redirects=False)
                    break
                except (httpx.ConnectError, OSError) as net_err:
                    last_net_err = net_err
                    if "Network is unreachable" in str(net_err) or getattr(net_err, "errno", None) == errno.ENETUNREACH:
                        continue
                    raise
            if resp is None:
                raise last_net_err or ConnectionError(f"No se pudo conectar a {host}")
        else:
            if upper == "HEAD":
                resp = await client.head(current_url, headers=headers, **req_kwargs)
            elif upper == "GET":
                resp = await client.get(current_url, headers=headers, **req_kwargs)
            else:
                resp = await client.request(method, current_url, headers=headers, **req_kwargs)

        if resp.status_code in (301, 302, 303, 307, 308):
            hdrs = getattr(resp, "headers", {}) or {}
            location = hdrs.get("location") or hdrs.get("Location")
            if is_httpx_client:
                await resp.aclose()
            if not location:
                raise ValueError("Redirección HTTP sin cabecera Location")
            current_url = urllib.parse.urljoin(current_url, location)
            if resp.status_code == 303 and upper != "HEAD":
                method = "GET"
            continue

        hdrs = getattr(resp, "headers", {}) or {}
        content_len = hdrs.get("content-length") or hdrs.get("Content-Length")
        if content_len and str(content_len).isdigit() and int(content_len) > max_bytes:
            if is_httpx_client:
                await resp.aclose()
            raise ValueError(f"Respuesta HTTP excede tamaño máximo permitido ({max_bytes} bytes)")

        if is_httpx_client:
            try:
                if upper != "HEAD":
                    chunks: List[bytes] = []
                    total = 0
                    async for chunk in resp.aiter_bytes(chunk_size=65536):
                        if not chunk:
                            continue
                        total += len(chunk)
                        if total > max_bytes:
                            raise ValueError(f"Cuerpo de respuesta HTTP excede {max_bytes} bytes")
                        chunks.append(chunk)
                    resp._content = b"".join(chunks)
            finally:
                await resp.aclose()
        else:
            raw_content = getattr(resp, "content", None)
            if isinstance(raw_content, (bytes, bytearray)) and len(raw_content) > max_bytes:
                raise ValueError(f"Cuerpo de respuesta HTTP excede {max_bytes} bytes")

        return resp

    raise ValueError(f"Demasiadas redirecciones HTTP (máximo {max_redirects})")


async def async_safe_http_head(
    client: Any,
    url: str,
    headers: Optional[Dict[str, str]] = None,
    max_redirects: int = 3,
    max_bytes: int = 10 * 1024 * 1024,
    allow_unpinned_client: bool = False,
) -> Any:
    return await async_safe_http_request(
        client,
        "HEAD",
        url,
        headers=headers,
        max_redirects=max_redirects,
        max_bytes=max_bytes,
        allow_unpinned_client=allow_unpinned_client,
    )


async def async_safe_http_get(
    client: Any,
    url: str,
    headers: Optional[Dict[str, str]] = None,
    max_redirects: int = 3,
    max_bytes: int = 10 * 1024 * 1024,
    allow_unpinned_client: bool = False,
) -> Any:
    return await async_safe_http_request(
        client,
        "GET",
        url,
        headers=headers,
        max_redirects=max_redirects,
        max_bytes=max_bytes,
        allow_unpinned_client=allow_unpinned_client,
    )


def safe_http_head(
    url: str,
    headers: Optional[Dict[str, str]] = None,
    timeout: Tuple[int, int] = (4, 6),
    max_redirects: int = 3,
) -> requests.Response:
    """Ejecuta HEAD HTTP seguro contra SSRF y DNS Rebinding validando cada salto."""
    current_url = url
    for _ in range(max_redirects + 1):
        if not is_safe_public_url(current_url, resolve_dns=False):
            raise ValueError(f"URL bloqueada por política SSRF: {current_url}")

        parsed = urllib.parse.urlparse(current_url)
        host = parsed.hostname or ""
        public_ips = resolve_and_validate_public_ips(host)
        resp = None
        last_net_err: Optional[Exception] = None
        for pinned_ip in public_ips:
            try:
                with _pin_host_ip(host, pinned_ip):
                    resp = requests.head(
                        current_url,
                        headers=headers,
                        timeout=timeout,
                        allow_redirects=False,
                        verify=True,
                    )
                break
            except (requests.exceptions.ConnectionError, OSError) as net_err:
                last_net_err = net_err
                if getattr(net_err, "errno", None) == errno.ENETUNREACH or "Network is unreachable" in str(net_err):
                    continue
                raise
        if resp is None:
            raise last_net_err or ConnectionError(f"No se pudo conectar a {host}")

        try:
            if resp.is_redirect or resp.status_code in (301, 302, 303, 307, 308):
                location = resp.headers.get("Location")
                if not location:
                    raise ValueError("Redirección HTTP sin cabecera Location")
                current_url = urllib.parse.urljoin(current_url, location)
                continue
            return resp
        finally:
            resp.close()

    raise ValueError(f"Demasiadas redirecciones HTTP (máximo {max_redirects})")
