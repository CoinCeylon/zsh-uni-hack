import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { AuthService } from '../services/auth-service.js';
import type { DisplaySector, Role, WarningDto } from '../types/domain.js';

interface AuthorizedClient {
  readonly socket: WebSocket;
  readonly isAuthorized: () => boolean;
  readonly role: Role;
  readonly sector: DisplaySector;
}

export function extractCookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return trimmed.slice(name.length + 1);
    }
  }
  return undefined;
}

export class AlertsBroadcaster {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly clients = new Set<AuthorizedClient>();

  attach(server: Server, authService: AuthService): void {
    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (pathname !== '/ws/alerts') {
        return;
      }

      const token = extractCookieValue(request.headers.cookie, 'shield_session');
      const user = authService.getUserFromSessionToken(token);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (user.firstLogin) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(request, socket, head, (ws) => {
        const client: AuthorizedClient = {
          socket: ws,
          isAuthorized: () => Boolean(authService.getUserFromSessionToken(token)),
          role: user.role,
          sector: user.sector,
        };
        this.clients.add(client);
        ws.on('close', () => {
          this.clients.delete(client);
        });
        ws.on('error', () => {
          this.clients.delete(client);
        });
      });
    });
  }

  broadcastWarning(warning: WarningDto): void {
    const payload = JSON.stringify({ type: 'warning', warning });
    for (const client of this.clients) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (!client.isAuthorized()) {
        client.socket.close(1008);
        continue;
      }
      const allowed =
        client.role === 'admin' ||
        warning.sector === client.sector ||
        warning.sector === 'All sectors';
      if (allowed) {
        client.socket.send(payload);
      }
    }
  }

  close(): void {
    for (const client of this.clients) {
      client.socket.close();
    }
    this.clients.clear();
    this.wss.close();
  }
}
