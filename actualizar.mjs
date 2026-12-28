// Renueva base-oficial.js sin navegador. Lo corre GitHub de lunes a viernes (.github/workflows/actualizar-base.yml).
// Usa el mismo código que actualizar-base.html, así las reglas de conteo están en un solo lugar.
import fs from 'node:fs';
import vm from 'node:vm';

const ARCHIVO = 'base-oficial.js';

// Lector mínimo del XML de la Legislatura: una lista de elementos con campos de texto.
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const texto = s => s.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/).map(p => p.startsWith('<![CDATA[') ? p.slice(9, -3)
  : p.replace(/<[^>]*>/g, '').replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (t, h, d, n) => h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENTIDADES[n] ?? t)).join('');
function hijos(xml) {
  const r = [], re = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<(\/?)([\w:.-]+)([^>]*?)(\/?)>/g; let m, nivel = 0, nombre = '', desde = 0;
  while ((m = re.exec(xml))) {
    if (!m[2]) continue;
    if (m[1]) { if (--nivel < 0) throw new Error('XML mal formado'); if (!nivel) r.push({ nodeName: nombre, xml: xml.slice(desde, m.index) }); }
    else if (m[4]) { if (!nivel) r.push({ nodeName: m[2], xml: '' }); }
    else if (!nivel++) { nombre = m[2]; desde = re.lastIndex; }
  }
  if (nivel) throw new Error('XML incompleto');
  return r.map(n => ({ nodeName: n.nodeName, get children() { return hijos(n.xml); }, get textContent() { return texto(n.xml); } }));
}
class DOMParser {
  parseFromString(s) {
    let raiz = null; try { raiz = hijos(s.replace(/^\uFEFF?\s*<\?xml[^>]*\?>/, '').replace(/\r\n?/g, '\n'))[0]; } catch (e) { /* se informa abajo */ }
    return { documentElement: raiz, querySelector: () => raiz && !/^html$/i.test(raiz.nodeName) ? null : {} };
  }
}

const leerBase = s => JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
const contar = b => ({ expedientes: b.exps.length, aprobados: b.exps.filter(e => e.s === 1 || (e.k && e.k.s === 1)).length, conComision: b.exps.filter(e => e.j && e.j.length).length, conTexto: b.exps.filter(e => e.x).length, particulares: (b.particulares || []).length, adhesiones: [...b.exps, ...(b.particulares || [])].reduce((s, e) => s + (e.ad || []).length, 0), sesiones: b.sesiones.length, despachos: Object.keys(b.despachos).length, reuniones: b.reuniones.length, asistencias: b.asistencia.sesiones.length });

// Una respuesta incompleta del servicio oficial no puede reemplazar datos buenos.
function controlar(nueva, vieja) {
  const n = contar(nueva), v = contar(vieja), mal = [];
  if (nueva.propios.length < 3) mal.push('el bloque figura con ' + nueva.propios.length + ' integrantes');
  if (nueva.inicio === vieja.inicio) for (const k in v) if (n[k] < v[k] * 0.98) mal.push(`${k}: había ${v[k]} y ahora llegan ${n[k]}`);
  return { n, v, mal };
}

const html = fs.readFileSync('actualizar-base.html', 'utf8'), partes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const codigo = [/window\.CONFIG\s*=/, /window\.Oficial\s*=/].map(re => partes.find(p => re.test(p)));
if (codigo.some(c => !c)) throw new Error('actualizar-base.html no tiene el código esperado');

const pedir = (u, o = {}) => fetch(u, { ...o, signal: AbortSignal.timeout(60000) });
const ctx = { fetch: pedir, DOMParser, console, setTimeout }; ctx.window = ctx; vm.createContext(ctx); codigo.forEach(c => vm.runInContext(c, ctx));

let paso = '';
const base = await ctx.Oficial.generar((t, n, m) => { if (t !== paso) { paso = t; console.log(t + (m > 1 ? ` (${m})` : '')); } });
const { n, v, mal } = controlar(base, leerBase(fs.readFileSync(ARCHIVO, 'utf8')));
console.log('Antes:', JSON.stringify(v)); console.log('Ahora:', JSON.stringify(n));
if (mal.length) { console.error('No se reemplaza la base. ' + mal.join('; ')); process.exit(1); }
fs.writeFileSync(ARCHIVO, '/* Datos públicos de la Legislatura. Lo renueva GitHub solo. */\nwindow.BASE_OFICIAL = ' + JSON.stringify(base) + ';\n');
console.log('Base renovada: ' + base.generado);
