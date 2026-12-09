// In-memory stand-in for a Cloudflare R2 bucket binding.
export function createR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options = {}) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(await new Response(value).arrayBuffer());
      objects.set(key, { bytes, httpMetadata: options.httpMetadata ?? {}, customMetadata: options.customMetadata ?? {} });
      return { key, size: bytes.length };
    },
    async get(key) {
      const o = objects.get(key);
      return o ? { body: new Blob([o.bytes]).stream(), httpMetadata: o.httpMetadata, size: o.bytes.length } : null;
    },
    async delete(key) { objects.delete(key); },
  };
}
