import asyncio
import contextlib
import ipaddress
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


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False

    # SEC-2026-059: Desenvolver IPv4-mapped IPv6 (ej. ::ffff:100.121.196.18 o ::ffff:7f00:1)
    # y bloquear prefijo NAT64 (64:ff9b::/96) además de 6to4/Teredo privados.
    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj in _NAT64_NET:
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
    return ips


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
        pinned_ip = public_ips[0]

        with _pin_host_ip(host, pinned_ip):
            resp = requests.get(
                current_url,
                headers=headers,
                timeout=timeout,
                allow_redirects=False,
                stream=True,
                verify=True,
            )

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
    **kwargs: Any,
) -> Any:
    """Ejecuta peticiones HTTP asíncronas con pinning IP anti-DNS-Rebinding y tope max_bytes."""
    import httpx

    current_url = url
    req_kwargs = dict(kwargs)
    is_httpx_client = isinstance(client, httpx.AsyncClient)

    for _ in range(max_redirects + 1):
        if not is_safe_public_url(current_url, resolve_dns=False):
            raise ValueError(f"URL bloqueada por política SSRF: {current_url}")

        parsed = urllib.parse.urlparse(current_url)
        host = parsed.hostname or ""
        public_ips = await asyncio.to_thread(resolve_and_validate_public_ips, host)
        pinned_ip = public_ips[0]

        upper = method.upper()
        if is_httpx_client:
            pinned_url, orig_netloc = _build_pinned_httpx_url(parsed, pinned_ip)
            merged_headers = dict(headers or {})
            if not any(k.lower() == "host" for k in merged_headers):
                merged_headers["Host"] = orig_netloc
            extensions = dict(req_kwargs.pop("extensions", {}) or {})
            if parsed.scheme == "https" and host:
                extensions.setdefault("sni_hostname", host)
            req = client.build_request(
                upper,
                pinned_url,
                headers=merged_headers,
                extensions=extensions,
                **req_kwargs,
            )
            resp = await client.send(req, stream=True, follow_redirects=False)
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
) -> Any:
    return await async_safe_http_request(
        client, "HEAD", url, headers=headers, max_redirects=max_redirects, max_bytes=max_bytes
    )


async def async_safe_http_get(
    client: Any,
    url: str,
    headers: Optional[Dict[str, str]] = None,
    max_redirects: int = 3,
    max_bytes: int = 10 * 1024 * 1024,
) -> Any:
    return await async_safe_http_request(
        client, "GET", url, headers=headers, max_redirects=max_redirects, max_bytes=max_bytes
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
        pinned_ip = public_ips[0]

        with _pin_host_ip(host, pinned_ip):
            resp = requests.head(
                current_url,
                headers=headers,
                timeout=timeout,
                allow_redirects=False,
                verify=True,
            )

        if resp.is_redirect or resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("Location")
            resp.close()
            if not location:
                raise ValueError("Redirección HTTP sin cabecera Location")
            current_url = urllib.parse.urljoin(current_url, location)
            continue

        resp.close()
        return resp

    raise ValueError(f"Demasiadas redirecciones HTTP (máximo {max_redirects})")
