/**
 * Adds the sub-pictures of a film frame in linear light (float) and writes their average with the grade
 * of the film. The pictures come as finished screen colours: before they are added, the brightest ones
 * are stretched to what the light behind them really was, and the average is pressed back the same way.
 * A lamp or a flame that moves then draws a bright streak, as on real film, instead of a grey smear, and
 * what stands still keeps exactly its colour.
 */
export class Accum {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly src: WebGLTexture;
  /** two float targets: the sum is read from one while the next sum is written into the other */
  private readonly tex: [WebGLTexture, WebGLTexture];
  private readonly fbs: [WebGLFramebuffer, WebGLFramebuffer];
  private readonly add: WebGLProgram;
  private readonly out: WebGLProgram;
  /** the target that holds the sum, -1: nothing yet */
  private cur = -1;
  private seed = 0;

  constructor(w: number, h: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('no WebGL2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float render targets');
    this.gl = gl;
    const texture = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.src = texture();
    const target = (): [WebGLTexture, WebGLFramebuffer] => {
      const t = texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('float target not complete');
      return [t, fb];
    };
    const a = target();
    const b = target();
    this.tex = [a[0], b[0]];
    this.fbs = [a[1], b[1]];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const vs = `#version 300 es
      out vec2 uv;
      void main() {
        vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
        uv = p;
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
      }`;
    // white on the screen stands for up to this much light: 1 / (ROOM - 1)
    const room = 'const float ROOM = 1.3;';
    this.add = this.program(
      vs,
      `#version 300 es
      precision highp float;
      in vec2 uv;
      uniform sampler2D src;
      uniform sampler2D sum;
      uniform float first;
      out vec4 o;
      ${room}
      vec3 lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
      void main() {
        vec4 s = first > 0.5 ? vec4(0.0) : texture(sum, uv);
        vec3 c = lin(texture(src, uv).rgb);
        c /= ROOM - max(c.r, max(c.g, c.b));
        o = s + vec4(c, 1.0);
      }`,
    );
    this.out = this.program(
      vs,
      `#version 300 es
      precision highp float;
      in vec2 uv;
      uniform sampler2D sum;
      uniform float fade;
      uniform float flash;
      uniform float gain;
      uniform float seed;
      uniform vec2 size;
      out vec4 o;
      ${room}
      vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec4 a = texture(sum, uv);
        vec3 c = a.rgb / max(a.a, 1.0) * gain;
        float top = max(c.r, max(c.g, c.b));
        c *= ROOM / (1.0 + top);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // the grade: cool shadows, warm lights, a little more bite in the middle
        c *= mix(vec3(0.95, 1.0, 1.06), vec3(1.0), smoothstep(0.0, 0.16, l));
        c *= mix(vec3(1.0), vec3(1.04, 1.0, 0.95), smoothstep(0.3, 1.1, l));
        vec3 k = clamp(c, 0.0, 1.0);
        c = mix(c, k * k * (3.0 - 2.0 * k), 0.1 * (1.0 - smoothstep(0.6, 1.0, l)));
        // the lens darkens towards the corners (the app darkens them a little more)
        vec2 q = (uv - 0.5) * vec2(size.x / size.y, 1.0);
        c *= 1.0 - 0.2 * smoothstep(0.5, 1.15, length(q));
        c = mix(c, vec3(1.0), flash);
        c *= fade;
        vec3 s = srgb(clamp(c, 0.0, 1.0));
        // dither against bands in a dark sky
        s += (hash(gl_FragCoord.xy + seed) + hash(gl_FragCoord.yx + seed * 1.37) - 1.0) / 255.0;
        o = vec4(s, 1.0);
      }`,
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindVertexArray(gl.createVertexArray());
  }

  private program(vs: string, fs: string) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    return p;
  }

  begin() {
    this.cur = -1;
  }

  /** adds the picture now on `img` */
  push(img: HTMLCanvasElement) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const first = this.cur < 0;
    // the first sum goes into target 0 (target 1 is bound, but not read); then they take turns
    const read = first ? 1 : this.cur;
    const write = first ? 0 : 1 - this.cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbs[write]);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.add);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[read]);
    gl.uniform1i(gl.getUniformLocation(this.add, 'src'), 0);
    gl.uniform1i(gl.getUniformLocation(this.add, 'sum'), 1);
    gl.uniform1f(gl.getUniformLocation(this.add, 'first'), first ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.cur = write;
  }

  /** the average onto the canvas: `fade` 0 is black, `flash` 1 is white, `gain` how much light the film gets */
  resolve(fade: number, flash: number, gain = 1) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (fade <= 0.001 || this.cur < 0) {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    gl.useProgram(this.out);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur]);
    gl.uniform1i(gl.getUniformLocation(this.out, 'sum'), 1);
    gl.uniform1f(gl.getUniformLocation(this.out, 'fade'), fade);
    gl.uniform1f(gl.getUniformLocation(this.out, 'flash'), flash);
    gl.uniform1f(gl.getUniformLocation(this.out, 'gain'), gain);
    gl.uniform1f(gl.getUniformLocation(this.out, 'seed'), (this.seed = (this.seed + 17.13) % 1000));
    gl.uniform2f(gl.getUniformLocation(this.out, 'size'), this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
