import { createServer }    from 'node:http';
import { join, dirname }   from 'node:path';
import { fileURLToPath }   from 'node:url';
import express             from 'express';
import { WebSocketServer } from 'ws';
import { register }        from './handlers/http.js';
import { handleConnection } from './handlers/ws.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT      = Number(process.env.PORT ?? 3000);

const app    = express();
const server = createServer(app);
const wss    = new WebSocketServer({ server });

app.use(express.json());
app.use(express.static(join(__dirname, '../../public')));

register(app);

wss.on('connection', handleConnection);

server.listen(PORT, () => {
  console.log(`🎮 2048 Online  →  http://localhost:${PORT}`);
});
