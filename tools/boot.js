// Loads the console tools and waits for the game: await (await import('/tools/boot.js')).default() (dev server only)
export default async (...names) => {
  for (let i = 0; i < 80; i++) { try { if (window.__g.world) break; } catch { /* still starting */ } await new Promise((r) => setTimeout(r, 400)); }
  for (const n of ['strip', 'joints', ...names]) { const t = await (await fetch(`/tools/${n}.js?raw&t=${Date.now()}`)).text(); (0, eval)(t.startsWith('export default') ? JSON.parse(t.slice(15).replace(/;?\s*(\/\/#[^\n]*)?\s*$/, '')) : t); }
};
