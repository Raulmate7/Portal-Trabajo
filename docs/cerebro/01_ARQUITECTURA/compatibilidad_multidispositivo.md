---
title: Estándares de Compatibilidad Multi-Dispositivo y PWA
tags: [arquitectura, frontend, mobile, pwa, ux]
updated: 2026-12-01
status: activo
---

# 📱 Compatibilidad Multi-Dispositivo (iOS, Android, iPad y Escritorio)

Volver a [[00_INDICE]].

## 1. Dispositivos Objetivo
- **iPhone (Safari iOS / PWA):** `375px`, `390px`, `430px` (vertical y horizontal con Notch / Dynamic Island).
- **Android Móvil (Chrome / PWA):** `360px`, `412px`.
- **iPad y Tablets Táctiles:** Vertical (`768px–1023px`) y Horizontal (`1024px–1180px`, `pointer: coarse`).
- **Escritorio:** `>=1280px`.

## 2. Reglas Obligatorias de Implementación Frontend
1. **Safe Areas iOS:** Compensar `env(safe-area-inset-top/left/right/bottom)` en cabecera fija (`Header.tsx`) y barras inferiores.
2. **Área táctil y tipografía móvil:** Controles interactivos críticos `>= 44x44px` (`ScopeTabs`, `LocationFilter`, botones `/admin`) y ningún `<input>/<select>/<textarea>` menor a `16px` en pantallas táctiles para evitar auto-zoom en Safari iOS.
3. **Menús táctiles e híbridos:** En `<1024px` mostrar las 12 rutas completas de Recursos sin recortar; en `>=1024px` con `pointer: coarse` permitir apertura por toque además de hover. Aplicar `overscroll-behavior: contain` y bloqueo limpio de scroll en `body`.
4. **PWA y Offline:** Iconos completos (`192x192`, `512x512`, `maskable`, `apple-touch-icon` `180x180`) y ruta real `/offline` servida por `sw.js`.
5. **Coordinación de barras flotantes:** Gestionar `--bottom-sticky-offset` para que `StickyMobileAd`, `CompareFloatingPill` y `CookieBanner` nunca se solapen.
6. **Aislamiento de bundle en `/admin/oficina`:** La futura vista gamificada Pixel-Art (Fase 4) cargará con `next/dynamic` exclusivamente dentro de `/admin/oficina` para no añadir peso al bundle público.
