<p align="center"><img src="branding/logo.svg" width="96" alt="Logotipo de DeviceDeck"></p>

# DeviceDeck

**Build locally. Preview everywhere.** (Desarrolla en local, previsualiza en todas las pantallas.)

DeviceDeck es un espacio de trabajo local que reúne una terminal integrada, la gestión de servidores web locales y previsualizaciones realistas en dispositivos, en una sola aplicación de escritorio (macOS y Windows).

> Estado: versión previa (0.x), aún sin publicar y sin instaladores firmados. El estado real está en [docs/PUBLIC_RELEASE_AUDIT.md](docs/PUBLIC_RELEASE_AUDIT.md).

<p align="center"><img src="docs/images/preview-iphone-terminal.png" alt="DeviceDeck en macOS" width="900"></p>

<sub>Captura real en macOS; los valores privados del terminal están difuminados.</sub>

DeviceDeck es una herramienta independiente. **No** es un producto de Apple y **no** reproduce Safari ni iOS exactamente.

## Qué hace

- Terminal real (PTY) junto a la vista previa, con pestañas, historial y desplazamiento.
- Gestor de servidor de desarrollo: iniciar, detener, reiniciar, detección de la URL, aviso de puerto ocupado.
- Detección de proyectos Node y Workers de Cloudflare al abrir una carpeta.
- Dispositivos: iPhone 12, iPhone 18 Pro / Pro Max, iPad mini, iPad Pro 11″ / 13″, MacBook Pro 16″ y perfil personalizado; orientación, zoom, zonas seguras, User-Agent y táctil.
- Comparación de 1–3 dispositivos, capturas de pantalla, perfiles por proyecto, servidores en segundo plano, sincronización con GitHub, modo «solo dispositivo», interfaz en español e inglés.

## Instalación

Todavía no hay versión pública: compílalo (abajo) o usa los instaladores de los artefactos de CI. **No están firmados**: en macOS pulsa con el botón derecho → *Abrir*; en Windows, *Más información → Ejecutar de todas formas*.

## Límites de la simulación

Las vistas previas usan el motor web de tu sistema (WKWebView en macOS, WebView2/Chromium en Windows), no Safari en un dispositivo real. Táctil, teclado virtual, desplazamiento, fuentes y funciones propias de iOS son aproximados o no existen. Resolución y densidad vienen de las especificaciones de Apple; zonas seguras, biseles y radios son **aproximaciones**. Más en [docs/DEVICE_SIMULATION.md](docs/DEVICE_SIMULATION.md).

## Seguridad y privacidad

La terminal usa los permisos de tu usuario y **no es un sandbox**. No hay telemetría, cuentas ni actualizador. Ver [docs/SECURITY.md](docs/SECURITY.md), [docs/PRIVACY.md](docs/PRIVACY.md) y [SECURITY.md](SECURITY.md).

## Compilar

```bash
npm ci
npm run tauri dev
npm run tauri build
npm run test:all
```

Requisitos: Node 20+, Rust estable y los [requisitos de Tauri 2](https://v2.tauri.app/start/prerequisites/).

## Licencia

[MIT](LICENSE).

---

## Perfiles por proyecto e idioma

- **Perfil por proyecto.** Cada proyecto recuerda su comando, nº de dispositivos (1–3), dispositivo, orientación, zoom, ventana del Mac, ubicación simulada y los interruptores de vista previa. Al abrirlo desde *Proyectos recientes* se restaura todo de un clic. Opción «Arrancar el servidor al abrir este proyecto».
- **Varios servidores a la vez.** Cambiar de proyecto ya no detiene nada: los terminales y el servidor del proyecto anterior siguen en segundo plano (punto verde en el menú) y al volver recuperas su terminal y su URL. El botón ■ del menú los cierra.
- **Idioma.** Español e inglés; *Ajustes → Idioma* (Automático sigue al sistema).

## Detección automática de proyectos

Al abrir una carpeta por primera vez, la app detecta el tipo y arranca sola: **Worker de Cloudflare** (`wrangler.toml/json/jsonc` → `npx wrangler dev`, o el script del `package.json` si ya usa wrangler; puerto 8787 por defecto) o proyecto **Node** (`dev`/`start`/`serve`). Si falta `node_modules`, ofrece ejecutar `<gestor> install` en vez de fallar. La URL que imprime el servidor se abre en el visor.

## Sincronizar proyectos de GitHub

*Menú de proyectos → «Sincronizar proyectos de GitHub…»* clona en `~/Downloads/github` (en Windows, `C:\Users\<tu usuario>\github`; configurable en Ajustes → GitHub) los repositorios tuyos que falten y hace `git pull --ff-only` en los que ya existen. No fusiona, sobrescribe ni borra nada: si un repo tiene cambios locales divergentes, se marca como fallido y no se toca. Excluye los archivados. Requiere `git` y la [GitHub CLI](https://cli.github.com) con sesión iniciada una vez (`gh auth login`); la app no guarda ni pide credenciales. Opcionalmente puedes indicar otro usuario u organización.

## Panel lateral

El botón de la esquina superior izquierda de la barra (o **Ctrl/⌘+B**) oculta el panel del terminal para dar todo el ancho a la vista previa; el estado se recuerda. El servidor y los terminales siguen funcionando mientras está oculto.

## Solo el dispositivo

El botón de marco con dispositivo en la barra (o **Ctrl/⌘+Shift+F**) deja a pantalla completa únicamente el dispositivo (o los 2–3 de la comparación), sin panel lateral, barras ni textos. **Esc** o el botón «Salir» que aparece arriba a la derecha al acercar el ratón vuelven a la vista normal; el servidor sigue funcionando. Los ajustes de zoom, orientación y ventana se conservan.
