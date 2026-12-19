// Vorübergehend: Vite-Dev-Server mit Proxy auf den laufenden Server (wird wieder gelöscht)
import basis from "./vite.config.ts";
export default { ...basis, server: { port: 5198, strictPort: true, proxy: { "/api": "http://localhost:5190" } } };
