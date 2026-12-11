import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import type { AttachedImage } from '../../shared/types.js';
import type { JsonSessionStore } from '../store/jsonStore.js';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const SAFE_ATTACHMENT_ID = /^img_[a-z0-9_]+\.(png|jpg|jpeg|webp|gif)$/i;

export function createAttachmentRoutes(store: JsonSessionStore): Hono {
  const app = new Hono();

  app.post('/attachments/image', async (c) => {
    try {
      const form = await c.req.formData();
      const entry = form.get('file');
      if (!entry || typeof entry === 'string') {
        return c.json({ error: 'Missing image file field ("file")' }, 400);
      }

      const mimeType = (entry.type || '').toLowerCase();
      const extFromMime = MIME_TO_EXT[mimeType];
      const extFromName = path.extname(entry.name || '').replace(/^\./, '').toLowerCase();
      const ext = extFromMime ?? (EXT_TO_MIME[extFromName] ? extFromName : undefined);
      if (!ext) {
        return c.json({ error: `Unsupported image type: ${mimeType || entry.name || 'unknown'}` }, 400);
      }

      const buf = Buffer.from(await entry.arrayBuffer());
      if (buf.length === 0) return c.json({ error: 'Empty image file' }, 400);
      if (buf.length > MAX_IMAGE_BYTES) {
        return c.json({ error: `Image exceeds 15 MB limit (${Math.round(buf.length / 1024 / 1024)} MB)` }, 400);
      }

      const id = `img_${Date.now().toString(36)}_${randomUUID().slice(0, 6)}.${ext}`;
      const localPath = path.join(store.attachmentsDir, id);
      await writeFile(localPath, buf);

      const image: AttachedImage = {
        id,
        name: entry.name?.trim() || id,
        mimeType: EXT_TO_MIME[ext] ?? 'image/png',
        size: buf.length,
        localPath,
        url: `/api/attachments/${encodeURIComponent(id)}`,
      };
      return c.json({ image }, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.get('/attachments/:id', async (c) => {
    const id = c.req.param('id');
    if (!SAFE_ATTACHMENT_ID.test(id)) {
      return c.json({ error: 'Invalid attachment id' }, 400);
    }
    const localPath = path.join(store.attachmentsDir, id);
    try {
      const data = await readFile(localPath);
      const ext = path.extname(id).replace(/^\./, '').toLowerCase();
      const mime = EXT_TO_MIME[ext] ?? 'application/octet-stream';
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return c.json({ error: 'Attachment not found' }, 404);
      }
      return c.json({ error: (err as Error).message }, 500);
    }
  });

  return app;
}
