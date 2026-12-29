// Character-cell renderer. Three passes:
//   scene  -> a few samples per cell
//   cells  -> picks the glyph whose shape best matches those samples
//   screen -> draws glyphs at native resolution
import { sceneFrag, bakeHead, bakeBody, bakePad, volumes } from './scene.glsl.js';

export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
export const glyph = (c) => c.charCodeAt(0) - 32;

const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

const CELLS = `#version 300 es
precision highp float; precision highp int;
out vec4 o;
uniform sampler2D uScene, uGlyphs, uOver;
uniform vec4 uWave;      // x,y = centre in cells, z = radius, w = band width
uniform float uTime, uAspect;
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy);
  ivec2 q=ivec2(c.x*2,c.y*3);
  vec4 s0=texelFetch(uScene,q+ivec2(0,2),0), s1=texelFetch(uScene,q+ivec2(1,2),0), s2=texelFetch(uScene,q+ivec2(0,1),0),
       s3=texelFetch(uScene,q+ivec2(1,1),0), s4=texelFetch(uScene,q,0), s5=texelFetch(uScene,q+ivec2(1,0),0);
  vec3 a0=vec3(s0.r,s1.r,s2.r), a1=vec3(s3.r,s4.r,s5.r), b0=vec3(s0.g,s1.g,s2.g), b1=vec3(s3.g,s4.g,s5.g);
  vec4 sum=s0+s1+s2+s3+s4+s5;
  float sa=sum.r, sb=sum.g, sg=sum.b, mask=sum.a;
  vec4 ov=texelFetch(uOver,c,0);
  float ring=length((vec2(c)+.5-uWave.xy)*vec2(1.,uAspect))-uWave.z;
  if(uWave.w>0.&&abs(ring)<uWave.w){
    float k=1.-abs(ring)/uWave.w;
    float r=hash(vec2(c)+floor(uTime*24.));
    if(r<k*.9){ o=vec4((16.+floor(hash(vec2(c)*1.7+floor(uTime*24.))*78.))/255.,(r<k*.45?2.:0.)/255.,k*.6,1.); return; }
  }
  if(ov.r>0.&&(mask<2.5||ov.a>.5)){ o=vec4(ov.r-1./255.,ov.g,0.,ov.b); return; }
  if(mask<.5){ o=vec4(0); return; }
  float ink=0., tot; vec3 v, w;
  if(sg>sa+sb){ ink=2.; v=w=vec3(1); tot=sg; }
  else if(sa>=sb){ v=a0; w=a1; tot=sa; }
  else { ink=1.; v=b0; w=b1; tot=sb; }
  float best=1e9; int id=0;
  int count=textureSize(uGlyphs,0).x;
  for(int g=0;g<count;g++){
    vec3 x=v-texelFetch(uGlyphs,ivec2(g,0),0).rgb, y=w-texelFetch(uGlyphs,ivec2(g,1),0).rgb;
    float d=dot(x,x)+dot(y,y);
    if(d<best){ best=d; id=g; }
  }
  o=vec4(float(id)/255.,ink/255.,tot/6.,1.);
}`;

const SCREEN = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uCells, uAtlas;
uniform vec2 uCell, uRes;
uniform vec4 uWave;
uniform float uAspect;
uniform vec3 uNight, uGround, uLightInk, uDarkInk, uAccent;
void main(){
  vec2 f=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
  vec2 c=floor(f/uCell);
  ivec2 sz=textureSize(uCells,0);
  ivec2 ci=ivec2(int(c.x),sz.y-1-int(c.y));
  vec4 k=texelFetch(uCells,ci,0);
  float ring=length((vec2(ci)+.5-uWave.xy)*vec2(1.,uAspect))-uWave.z;
  vec3 bg=ring<0.?uGround:uNight;
  int id=int(k.r*255.+.5), ink=int(k.g*255.+.5);
  vec2 q=f-c*uCell;
  float cov=texelFetch(uAtlas,ivec2(id*int(uCell.x)+int(q.x),int(q.y)),0).r;
  vec3 col=ink==0?uLightInk:ink==1?uDarkInk:uAccent;
  float under=ink==1?.62:ink==0?.16:.10;
  vec3 r=mix(bg,col,k.b*under);
  o=vec4(mix(r,col,cov*k.a),1.);
}`;

function program(gl, frag) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  return p;
}

function finish(gl, p) {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join('\n');
    throw new Error(`Shader failed: ${gl.getProgramInfoLog(p)}\n${logs}`);
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const { name } = gl.getActiveUniform(p, i);
    u[name] = gl.getUniformLocation(p, name);
  }
  return u;
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class Ascii {
  constructor(canvas, colors) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.colors = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, rgb(v)]));
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    // Half-float volumes where they can be rendered to; otherwise 8-bit over a shorter range.
    this.float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.scale = this.float ? 1 : 0.7;
    this.times = {};
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.volumes = {};
    for (const k of Object.keys(volumes)) this.volumes[k] = this.emptyVolume();
  }

  // Compiles without blocking the page where the browser allows it.
  async compile(name, frag) {
    const { gl, parallel } = this;
    const t0 = performance.now();
    const p = program(gl, frag);
    await new Promise((r) => setTimeout(r));
    if (parallel) while (!gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 15));
    const u = finish(gl, p);
    this.times[name] = Math.round(performance.now() - t0);
    return [p, u];
  }

  // Enough to draw the gamepad intro.
  async ready() {
    const pad = this.bake('pad', bakePad);
    const main = await Promise.all([this.compile('scene', sceneFrag), this.compile('cells', CELLS), this.compile('screen', SCREEN)]);
    await pad;
    this.programs = main.map((m) => m[0]);
    this.u = main.map((m) => m[1]);
  }

  // The bust, which loads while the intro plays.
  async bust() {
    await Promise.all([this.bake('body', bakeBody), this.bake('head', bakeHead)]);
  }

  emptyVolume(size = [1, 1, 1]) {
    const { gl } = this;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, 1, this.float ? gl.RGBA16F : gl.RGBA8, ...size);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  async bake(name, frag) {
    const { gl } = this;
    const { c, h, size } = volumes[name];
    const [p, u] = await this.compile(`bake ${name}`, frag);
    const tex = this.emptyVolume(size);
    const fbo = gl.createFramebuffer();
    for (let z = 0; z < size[2]; ) {
      // a few slices at a time, so the intro keeps moving
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, size[0], size[1]);
      gl.useProgram(p);
      gl.uniform3fv(u.uC, c);
      gl.uniform3fv(u.uH, h);
      gl.uniform3fv(u.uSize, size);
      gl.uniform1f(u.uScale, this.scale);
      for (const end = Math.min(size[2], z + 24); z < end; z++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
        gl.uniform1f(u.uZ, z);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      await new Promise((r) => setTimeout(r));
    }
    gl.deleteFramebuffer(fbo);
    gl.deleteProgram(p);
    gl.deleteTexture(this.volumes[name]);
    this.volumes[name] = tex;
  }

  texture(old, w, h, data = null) {
    const { gl } = this;
    if (old) gl.deleteTexture(old);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  target(old, w, h) {
    const { gl } = this;
    if (old) gl.deleteFramebuffer(old.fbo);
    const tex = this.texture(old?.tex, w, h);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  resize(cssW, cssH, dpr, cellCss) {
    const cw = Math.max(5, Math.round(cellCss * dpr));
    const size = cw / 0.6;
    const ch = Math.round(size * 1.08);
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.dpr = dpr;
    this.cw = cw;
    this.ch = ch;
    this.cols = Math.ceil(this.canvas.width / cw);
    this.rows = Math.ceil(this.canvas.height / ch);
    this.cellW = cw / dpr;
    this.cellH = ch / dpr;
    this.scene = this.target(this.scene, this.cols * 2, this.rows * 3);
    this.cells = this.target(this.cells, this.cols, this.rows);
    this.over = new Uint8Array(this.cols * this.rows * 4);
    this.overTex = this.texture(this.overTex, this.cols, this.rows, this.over);
    this.buildAtlas(cw, ch);
  }

  buildAtlas(cw, ch) {
    const c = document.createElement('canvas');
    c.width = cw * 95;
    c.height = ch;
    const x = c.getContext('2d', { willReadFrequently: true });
    // Fit the font so its advance is exactly one cell.
    x.font = '100px "Martian Mono"';
    x.fontStretch = 'condensed';
    const adv = x.measureText('M').width / 100;
    const px = Math.min(cw / adv, ch * 0.98);
    x.font = `500 ${px}px "Martian Mono"`;
    x.fontStretch = 'condensed';
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'alphabetic';
    CHARS.forEach((s, i) => {
      x.save();
      x.beginPath();
      x.rect(i * cw, 0, cw, ch);
      x.clip();
      x.fillText(s, (i + 0.5) * cw, Math.round(ch * 0.79));
      x.restore();
    });
    const img = x.getImageData(0, 0, c.width, ch);
    const rgba = new Uint8Array(img.data.length);
    for (let i = 0; i < rgba.length; i += 4) rgba[i] = img.data[i + 3];
    this.atlas = this.texture(this.atlas, c.width, ch, rgba);

    // Average coverage of each glyph over a 2x3 grid.
    const vec = Array.from({ length: 95 }, () => new Float32Array(6));
    const max = new Float32Array(6);
    for (let g = 0; g < 95; g++) {
      const cnt = new Float32Array(6);
      for (let y = 0; y < ch; y++) {
        for (let xx = 0; xx < cw; xx++) {
          const k = Math.min(2, ((y * 3) / ch) | 0) * 2 + Math.min(1, ((xx * 2) / cw) | 0);
          vec[g][k] += rgba[(y * c.width + g * cw + xx) * 4];
          cnt[k]++;
        }
      }
      for (let k = 0; k < 6; k++) {
        vec[g][k] /= cnt[k];
        max[k] = Math.max(max[k], vec[g][k]);
      }
    }
    const top = Math.max(...max) * 0.86;
    const data = new Uint8Array(95 * 2 * 4);
    vec.forEach((v, g) => {
      for (let k = 0; k < 6; k++) {
        data[((k < 3 ? 0 : 95) + g) * 4 + (k % 3)] = Math.min(255, (v[k] / top) * 255);
      }
    });
    this.glyphs = this.texture(this.glyphs, 95, 2, data);
  }

  bind(unit, tex, loc, kind = this.gl.TEXTURE_2D) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, tex);
    gl.uniform1i(loc, unit);
  }

  // s: origin and unit in CSS px, plus the scene uniforms
  render(s) {
    const { gl } = this;
    const [ps, pc, pf] = this.programs;
    const [us, uc, uf] = this.u;
    const sx = 2 / this.cellW;
    const sy = 3 / this.cellH;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, this.scene.w, this.scene.h);
    gl.useProgram(ps);
    this.bind(4, this.volumes.head, us.uHead, gl.TEXTURE_3D);
    this.bind(5, this.volumes.body, us.uBody, gl.TEXTURE_3D);
    this.bind(6, this.volumes.pad, us.uPad, gl.TEXTURE_3D);
    gl.uniform1f(us.uScale, this.scale);
    gl.uniform1i(us.uSteps, 80);
    gl.uniform2f(us.uCenter, s.x * sx, this.scene.h - s.y * sy);
    gl.uniform2f(us.uUnit, s.unit * sx, s.unit * sy);
    gl.uniformMatrix3fv(us.uHeadR, false, s.headR);
    gl.uniformMatrix3fv(us.uBodyR, false, s.bodyR);
    gl.uniformMatrix3fv(us.uPadR, false, s.padR);
    gl.uniform3fv(us.uPadPos, s.padPos);
    gl.uniform3fv(us.uGaze, s.gaze);
    gl.uniform3fv(us.uLight, s.light);
    gl.uniform4fv(us.uPress, s.press);
    gl.uniform2fv(us.uStick, s.stick);
    gl.uniform1f(us.uBlink, s.blink);
    gl.uniform1f(us.uMorph, s.morph);
    gl.uniform1f(us.uTime, s.time);
    gl.uniform1f(us.uBreath, s.breath);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const wave = [s.x / this.cellW, this.rows - s.y / this.cellH, s.wave / this.cellW, s.band / this.cellW];
    const aspect = this.cellH / this.cellW;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.cells.fbo);
    gl.viewport(0, 0, this.cols, this.rows);
    gl.useProgram(pc);
    this.bind(0, this.scene.tex, uc.uScene);
    this.bind(1, this.glyphs, uc.uGlyphs);
    this.bind(2, this.overTex, uc.uOver);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.cols, this.rows, gl.RGBA, gl.UNSIGNED_BYTE, this.over);
    gl.uniform4fv(uc.uWave, wave);
    gl.uniform1f(uc.uTime, s.time);
    gl.uniform1f(uc.uAspect, aspect);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(pf);
    this.bind(0, this.cells.tex, uf.uCells);
    this.bind(1, this.atlas, uf.uAtlas);
    gl.uniform2f(uf.uCell, this.cw, this.ch);
    gl.uniform2f(uf.uRes, this.canvas.width, this.canvas.height);
    gl.uniform4fv(uf.uWave, wave);
    gl.uniform1f(uf.uAspect, aspect);
    for (const [k, v] of Object.entries(this.colors)) gl.uniform3fv(uf[k], v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Overlay writes, in cell coordinates with row 0 at the top.
  put(col, row, id, ink, alpha) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    const i = ((this.rows - 1 - row) * this.cols + col) * 4;
    this.over[i] = id + 1;
    this.over[i + 1] = ink;
    this.over[i + 2] = alpha * 255;
    this.over[i + 3] = this.front ? 255 : 0; // drawn over him rather than behind
  }
}
