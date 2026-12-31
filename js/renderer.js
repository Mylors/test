// flame-lily WebGL2 port — multi-pass HDR, shadow map, pixelizer, and bloom renderer
window.FlameLily = window.FlameLily || {};

(function (FL) {
  const {
    W, H, T_HIT, T_RISE, T_DIVE, T_BURN, T_OUT, T_END,
    Y_LOW, Y_TOP, OMEGA, PHI0, SPIN, DOME_C, BEATS, T_LIGHT,
    LIVE, CELL, POSE, STUDIO, STUDIO_LIT,
    N_FLY, N_ASH, N_TRAIL, N_BURST,
    TEPAL, TUBE, ANTHER, ROSE, LEAF, RIBBON, KNOT, STEM,
    RNG, sm, rad, vAdd, vSub, vScale, vNorm, unit, rotY,
    mat4Mul, mat4MulVec4, lookAt, perspective, ortho,
    Spin, Sparks, Camera, Bouquet, Sway, SHADERS,
  } = FL;

  const PRESETS = {
    mobile:   { label: 'Mobile',           scale: 0.25, shadow: 512,  shTaps: 4,  shadowSkip: 2, particles: 0.028, mesh: 'mobile',   lowGrid: true,  fastShade: true,  outScale: 0.5 },
    fast:     { label: 'Fast (540p)',      scale: 0.5,  shadow: 1024, shTaps: 8,  shadowSkip: 1, particles: 0.12,  mesh: 'fast',     lowGrid: true,  fastShade: true,  outScale: 0.5 },
    balanced: { label: 'Balanced (1080p)', scale: 1.0,  shadow: 2048, shTaps: 16, shadowSkip: 1, particles: 0.35,  mesh: 'balanced', lowGrid: false, fastShade: false, outScale: 1.0 },
    high:     { label: 'High (1080p+)',    scale: 1.0,  shadow: 2048, shTaps: 24, shadowSkip: 1, particles: 0.70,  mesh: 'ultra',    lowGrid: false, fastShade: false, outScale: 1.0 },
    ultra:    { label: 'Ultra (4K orig)',  scale: 2.0,  shadow: 4096, shTaps: 24, shadowSkip: 1, particles: 1.00,  mesh: 'ultra',    lowGrid: false, fastShade: false, outScale: 1.0 },
  };

  const MESH_RES = {
    mobile:   [[18, 8],  [12, 12], [8, 5],   [20, 16], [14, 5]],
    fast:     [[26, 10], [16, 16], [10, 6],  [28, 24], [20, 6]],
    balanced: [[56, 16], [28, 28], [16, 10], [48, 48], [40, 10]],
    ultra:    [[96, 24], [40, 44], [24, 12], [80, 96], [64, 12]],
  };

  const modPos = (x, m) => ((x % m) + m) % m;

  class FlameLilyRenderer {
    constructor(canvas, presetKey = 'balanced', seed = 14) {
      this.canvas = canvas;
      this.seed = seed;
      this.presetKey = presetKey;
      this.FOV = 32;
      this.light = unit([-0.42, 0.80, 0.72]);
      this.resources = [];
      this.targetResources = [];

      const gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      });
      if (!gl) {
        throw new Error('WebGL2 is not supported in this browser.');
      }
      this.gl = gl;

      const extFloat = gl.getExtension('EXT_color_buffer_float');
      const extHalf = gl.getExtension('EXT_color_buffer_half_float');
      if (!extFloat && !extHalf) {
        throw new Error('Float/Half-Float render targets (EXT_color_buffer_float) are not supported.');
      }
      this.hasFloatLinear = !!gl.getExtension('OES_texture_float_linear');
      this.maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);

      this.canvas.width = W;
      this.canvas.height = H;
    }

    init() {
      const t0 = performance.now();
      this.rng = new RNG(this.seed);
      this.spin = new Spin();
      this.bq = new Bouquet(this.rng, this.spin);
      this.sparks = new Sparks(this.bq.hero, this.spin);
      this.cam = new Camera(this.bq.hero, this.spin);
      this.sway = new Sway(this.bq, this.spin);
      this._initDataTextures();
      this._initPrograms();
      this._initQuads();
      this.setQuality(this.presetKey);
      this.prepMs = performance.now() - t0;
    }

    _compileShader(type, src) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error(`Shader compile error:\n${log}`);
      }
      return sh;
    }

    _createProgram(vsSrc, fsSrc) {
      const gl = this.gl;
      const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
      const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(prog);
        gl.deleteProgram(prog);
        throw new Error(`Program link error:\n${log}`);
      }
      const uniforms = {};
      const nU = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < nU; i++) {
        const info = gl.getActiveUniform(prog, i);
        if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
      }
      return { prog, u: uniforms };
    }

    _makeDataTex(w, h, data) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
      return tex;
    }

    _initDataTextures() {
      // Patches: 9 x NP
      this.patchTex = this._makeDataTex(9, this.bq.count, this.bq.data);

      // Path: 1024 x ceil(2*n / 1024)
      const pathLen = 2 * this.sparks.n;
      const pathH = Math.ceil(pathLen / 1024);
      const pathBuf = new Float32Array(1024 * pathH * 4);
      pathBuf.set(this.sparks.tab);
      this.pathTex = this._makeDataTex(1024, pathH, pathBuf);

      // Sway: NP x frames
      this.swayTex = this._makeDataTex(this.sway.n, this.sway.frames, this.sway.tab);
    }

    _initPrograms() {
      this.pMesh = this._createProgram(SHADERS.MESH_VS, SHADERS.MESH_FS);
      this.pShadow = this._createProgram(SHADERS.SHADOW_VS, SHADERS.SHADOW_FS);
      this.pFly = this._createProgram(SHADERS.FLY_VS, SHADERS.PT_FS);
      this.pAsh = this._createProgram(SHADERS.ASH_VS, SHADERS.PT_FS);
      this.pTrail = this._createProgram(SHADERS.TRAIL_VS, SHADERS.PT_FS);
      this.pBurst = this._createProgram(SHADERS.BURST_VS, SHADERS.PT_FS);
      this.pFlare = this._createProgram(SHADERS.FLARE_VS, SHADERS.FLARE_FS);
      this.pCompose = this._createProgram(SHADERS.QUAD_VS, SHADERS.COMPOSE_FS);
      this.pPixel = this._createProgram(SHADERS.QUAD_VS, SHADERS.PIXEL_FS);
      this.pResolve = this._createProgram(SHADERS.QUAD_VS, SHADERS.RESOLVE_FS);
      this.pDown = this._createProgram(SHADERS.QUAD_VS, SHADERS.DOWN_FS);
      this.pUp = this._createProgram(SHADERS.QUAD_VS, SHADERS.UP_FS);
      this.pFinal = this._createProgram(SHADERS.QUAD_VS, SHADERS.FINAL_FS);
    }

    _createGridVAO(ids, ns, nu) {
      const gl = this.gl;
      const nVerts = (ns + 1) * (nu + 1);
      const verts = new Float32Array(nVerts * 2);
      let vi = 0;
      for (let is = 0; is <= ns; is++) {
        const s = is / ns;
        for (let iu = 0; iu <= nu; iu++) {
          const u = -1 + (2 * iu) / nu;
          verts[vi++] = s;
          verts[vi++] = u;
        }
      }
      const indices = new Uint32Array(ns * nu * 6);
      let ii = 0;
      const row = nu + 1;
      for (let is = 0; is < ns; is++) {
        for (let iu = 0; iu < nu; iu++) {
          const a = is * row + iu;
          const b = (is + 1) * row + iu;
          const c = is * row + (iu + 1);
          const d = (is + 1) * row + (iu + 1);
          indices[ii++] = a; indices[ii++] = b; indices[ii++] = c;
          indices[ii++] = c; indices[ii++] = b; indices[ii++] = d;
        }
      }

      const vao = this._track('vao', gl.createVertexArray());
      gl.bindVertexArray(vao);

      const vb = this._track('buf', gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      const ibInst = this._track('buf', gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, ibInst);
      gl.bufferData(gl.ARRAY_BUFFER, new Int32Array(ids), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribIPointer(1, 1, gl.INT, 0, 0);
      gl.vertexAttribDivisor(1, 1);

      const ebo = this._track('buf', gl.createBuffer());
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

      gl.bindVertexArray(null);
      return { vao, indexCount: indices.length, instanceCount: ids.length };
    }

    _buildMeshes(level) {
      const kd = this.bq.kind;
      const filter = (kinds) => {
        const out = [];
        for (let i = 0; i < kd.length; i++) if (kinds.includes(kd[i])) out.push(i);
        return out;
      };
      const r = MESH_RES[level] || MESH_RES.balanced;
      this.meshes = [
        this._createGridVAO(filter([TEPAL, LEAF]), r[0][0], r[0][1]),
        this._createGridVAO(filter([ROSE]), r[1][0], r[1][1]),
        this._createGridVAO(filter([TUBE, ANTHER]), r[2][0], r[2][1]),
        this._createGridVAO(filter([RIBBON, KNOT]), r[3][0], r[3][1]),
        this._createGridVAO(filter([STEM]), r[4][0], r[4][1]),
      ];
    }

    _initQuads() {
      const gl = this.gl;
      // Fullscreen triangle
      this.quadVAO = gl.createVertexArray();
      gl.bindVertexArray(this.quadVAO);
      const qb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, qb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      // Flare quad
      this.flareVAO = gl.createVertexArray();
      gl.bindVertexArray(this.flareVAO);
      const fb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, fb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    _disposeDynamic() {
      const gl = this.gl;
      for (const item of this.targetResources) {
        if (item.type === 'tex') gl.deleteTexture(item.obj);
        else if (item.type === 'fbo') gl.deleteFramebuffer(item.obj);
        else if (item.type === 'buf') gl.deleteBuffer(item.obj);
        else if (item.type === 'vao') gl.deleteVertexArray(item.obj);
      }
      this.targetResources = [];
    }

    _track(type, obj) {
      this.targetResources.push({ type, obj });
      return obj;
    }

    _makeColorTex(w, h, linear = false, mipmap = false) {
      const gl = this.gl;
      const tex = this._track('tex', gl.createTexture());
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        mipmap ? gl.LINEAR_MIPMAP_NEAREST : (linear ? gl.LINEAR : gl.NEAREST)
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      if (mipmap) gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    }

    _makeDepthTex(w, h, shadowCompare = false) {
      const gl = this.gl;
      const tex = this._track('tex', gl.createTexture());
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, shadowCompare ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, shadowCompare ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (shadowCompare) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      return tex;
    }

    _makeFBO(colors, depth = null) {
      const gl = this.gl;
      const fbo = this._track('fbo', gl.createFramebuffer());
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const bufs = [];
      for (let i = 0; i < colors.length; i++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, colors[i], 0);
        bufs.push(gl.COLOR_ATTACHMENT0 + i);
      }
      if (depth) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      }
      gl.drawBuffers(bufs.length ? bufs : [gl.NONE]);
      const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (st !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error(`Incomplete framebuffer: 0x${st.toString(16)}`);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return fbo;
    }

    _makeCloud(aData, pidData) {
      const gl = this.gl;
      const vao = this._track('vao', gl.createVertexArray());
      gl.bindVertexArray(vao);

      const ab = this._track('buf', gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, ab);
      gl.bufferData(gl.ARRAY_BUFFER, aData, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

      const pb = this._track('buf', gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, pidData, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribIPointer(1, 1, gl.INT, 0, 0);

      gl.bindVertexArray(null);
      return { vao, count: pidData.length };
    }

    _buildSurfacePoints(rng, n, cdf) {
      const pid = new Int32Array(n);
      const N = cdf.length;
      for (let i = 0; i < n; i++) {
        const u = rng.random();
        let lo = 0, hi = N - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cdf[mid] < u) lo = mid + 1;
          else hi = mid;
        }
        pid[i] = lo;
      }
      pid.sort();
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        a[o] = rng.random();
        a[o + 1] = rng.random() * 2 - 1;
        a[o + 2] = rng.random();
        a[o + 3] = rng.random();
      }
      return this._makeCloud(a, pid);
    }

    setQuality(presetKey) {
      const gl = this.gl;
      this._disposeDynamic();
      this.presetKey = presetKey;
      const p = PRESETS[presetKey] || PRESETS.balanced;

      // Clamp scale if max texture size is small
      let scale = p.scale;
      if (H * scale > this.maxTexSize) scale = Math.min(scale, 1.0);
      this.scale = scale;
      this.renderW = Math.round(W * scale);
      this.renderH = Math.round(H * scale);
      this.outW = Math.round(W * (p.outScale || 1.0));
      this.outH = Math.round(H * (p.outScale || 1.0));
      this.canvas.width = this.outW;
      this.canvas.height = this.outH;
      this.shadowSize = Math.min(p.shadow, this.maxTexSize);
      this.shTaps = p.shTaps || 16;
      this.shadowSkip = p.shadowSkip || 1;
      this.fastShade = !!p.fastShade;
      this.frameCounter = 0;
      this.particleDensity = p.particles;
      this.useResolve = scale > 1.01;
      this.cellSize = Math.max(1, Math.round(CELL * scale)); // 1, 2, 4, or 8
      this.lowGrid = !!p.lowGrid && !this.useResolve;
      this.pixelW = this.lowGrid ? Math.round(this.renderW / this.cellSize) : this.renderW;
      this.pixelH = this.lowGrid ? Math.round(this.renderH / this.cellSize) : this.renderH;
      this.flareManualDep = this.lowGrid && this.cellSize > 1;

      this._buildMeshes(p.mesh || 'balanced');

      // Build particle clouds
      const rngP = new RNG(this.seed + 7919);
      const area = this.bq.area;
      const cdf = new Float64Array(area.length);
      let sum = 0;
      for (let i = 0; i < area.length; i++) { sum += area[i]; cdf[i] = sum; }
      for (let i = 0; i < area.length; i++) cdf[i] /= sum;

      const nFly = Math.round(N_FLY * this.particleDensity);
      const nAsh = Math.round(N_ASH * this.particleDensity);
      const nTrail = Math.round(N_TRAIL * this.particleDensity);
      const nBurst = Math.round(N_BURST * this.particleDensity);
      this.totalParticles = nFly + nAsh + nTrail + nBurst;

      this.flyCloud = this._buildSurfacePoints(rngP, nFly, cdf);
      this.ashCloud = this._buildSurfacePoints(rngP, nAsh, cdf);

      // Trail particles
      {
        const vis = [];
        for (let t = 0; t < T_DIVE; t += 1 / 2000) vis.push(t);
        for (let t = T_OUT; t < T_END; t += 1 / 2000) vis.push(t);
        const a = new Float32Array(nTrail * 4);
        const pid = new Int32Array(nTrail);
        const vLen = vis.length;
        for (let i = 0; i < nTrail; i++) {
          const o = i * 4;
          a[o] = vis[rngP.int(0, vLen)] + rngP.random() / 2000;
          a[o + 1] = rngP.random();
          a[o + 2] = rngP.random();
          a[o + 3] = rngP.random();
          pid[i] = rngP.random() < 0.5 ? 0 : 1;
        }
        this.trailCloud = this._makeCloud(a, pid);
      }

      // Burst particles
      {
        const a = new Float32Array(nBurst * 4);
        const pid = new Int32Array(nBurst);
        for (let i = 0; i < nBurst; i++) {
          const o = i * 4;
          a[o] = rngP.random();
          a[o + 1] = rngP.random();
          a[o + 2] = rngP.random();
          a[o + 3] = rngP.random();
          pid[i] = rngP.random() < 0.22 ? 1 : 0;
        }
        this.burstCloud = this._makeCloud(a, pid);
      }

      // Render targets
      const rw = this.renderW, rh = this.renderH;
      this.hdr = this._makeColorTex(rw, rh, false);
      this.hdr2 = this._makeColorTex(rw, rh, false);
      this.dep = this._makeDepthTex(rw, rh, false);
      this.mainFBO = this._makeFBO([this.hdr, this.hdr2], this.dep);

      this.comp0Tex = this._makeColorTex(rw, rh, false);
      this.comp0FBO = this._makeFBO([this.comp0Tex]);

      this.litTex = this._makeColorTex(rw, rh, false, this.useResolve);
      this.litFBO = this._makeFBO([this.litTex], this.dep);

      this.comp1Tex = this._makeColorTex(this.pixelW, this.pixelH, !this.lowGrid);
      this.glowpTex = this._makeColorTex(this.pixelW, this.pixelH, true);
      this.comp1FBO = this._makeFBO([this.comp1Tex, this.glowpTex]);
      this.comp1LitFBO = this.flareManualDep ? null : this._makeFBO([this.comp1Tex, this.glowpTex], this.dep);

      this.shmTex = this._makeDepthTex(this.shadowSize, this.shadowSize, true);
      this.shFBO = this._makeFBO([], this.shmTex);

      if (this.useResolve) {
        this.resTex = this._makeColorTex(W, H, true);
        this.resFBO = this._makeFBO([this.resTex]);
        this.res2Tex = this._makeColorTex(W, H, true);
        this.res2FBO = this._makeFBO([this.res2Tex]);
      }

      // Bloom pyramid (starts from W/2 on desktop, or 135x240 on mobile)
      this.mips = [];
      const mipStart = this.lowGrid ? 3 : 1;
      const mipEnd = this.fastShade ? 6 : 7;
      for (let i = mipStart; i <= mipEnd; i++) {
        const mw = Math.max(1, W >> i);
        const mh = Math.max(1, H >> i);
        const tex = this._makeColorTex(mw, mh, true);
        const fbo = this._makeFBO([tex]);
        this.mips.push({ w: mw, h: mh, tex, fbo });
      }
    }

    _bindDataTextures() {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.patchTex);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.pathTex);
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, this.swayTex);
    }

    _unbindSamplers() {
      const gl = this.gl;
      for (let i = 0; i < 4; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    }

    _setCommonUniforms(p, c) {
      const gl = this.gl;
      const u = p.u;
      if (u.uPatches !== undefined) gl.uniform1i(u.uPatches, 4);
      if (u.uPath !== undefined) gl.uniform1i(u.uPath, 5);
      if (u.uSway !== undefined) gl.uniform1i(u.uSway, 6);
      if (u.NP !== undefined) gl.uniform1i(u.NP, this.sway.n);
      if (u.PATH_N !== undefined) gl.uniform1i(u.PATH_N, this.sparks.n);
      if (u.SWAY_MAX !== undefined) gl.uniform1i(u.SWAY_MAX, this.sway.frames - 2);
      if (u.SHZ !== undefined) gl.uniform1f(u.SHZ, this.sway.HZ);
      if (u.LIVE !== undefined) gl.uniform1f(u.LIVE, LIVE);
      if (u.T !== undefined) gl.uniform1f(u.T, c.T);
      if (u.TH !== undefined) gl.uniform1f(u.TH, c.TH);
      if (u.HITT !== undefined) gl.uniform1f(u.HITT, T_HIT);
      if (u.RISE !== undefined) gl.uniform1f(u.RISE, T_RISE);
      if (u.OMG !== undefined) gl.uniform1f(u.OMG, OMEGA);
      if (u.PH0 !== undefined) gl.uniform1f(u.PH0, PHI0);
      if (u.TH0 !== undefined) gl.uniform1f(u.TH0, c.TH0);
      if (u.SPN !== undefined) gl.uniform1f(u.SPN, SPIN);
      if (u.YLO !== undefined) gl.uniform1f(u.YLO, Y_LOW);
      if (u.YHI !== undefined) gl.uniform1f(u.YHI, Y_TOP);
      if (u.TBURN !== undefined) gl.uniform1f(u.TBURN, T_BURN);
      if (u.TLIGHT !== undefined) gl.uniform1f(u.TLIGHT, T_LIGHT);
      if (u.BEAT !== undefined) gl.uniform2f(u.BEAT, BEATS[0], BEATS[1]);
      if (u.TEND !== undefined) gl.uniform1f(u.TEND, T_END);
      if (u.HERO !== undefined) gl.uniform3f(u.HERO, this.bq.hero[0], this.bq.hero[1], this.bq.hero[2]);
      if (u.DOME !== undefined) gl.uniform3f(u.DOME, DOME_C[0], DOME_C[1], DOME_C[2]);
      if (u.VP !== undefined) gl.uniformMatrix4fv(u.VP, true, c.VP);
      if (u.LVP !== undefined) gl.uniformMatrix4fv(u.LVP, true, c.LVP);
      if (u.PXU !== undefined) gl.uniform1f(u.PXU, c.PXU);
      if (u.PSCALE !== undefined) gl.uniform1f(u.PSCALE, this.renderH / 3840.0);
      if (u.PDENS_INV !== undefined) gl.uniform1f(u.PDENS_INV, 1.0 / this.particleDensity);
      if (u.CELLS !== undefined) gl.uniform1f(u.CELLS, 150.0);
      if (u.EYE !== undefined) gl.uniform3f(u.EYE, c.EYE[0], c.EYE[1], c.EYE[2]);
      if (u.KEY !== undefined) gl.uniform3f(u.KEY, this.light[0], this.light[1], this.light[2]);
      if (u.SPK0 !== undefined) gl.uniform3f(u.SPK0, c.SPK0[0], c.SPK0[1], c.SPK0[2]);
      if (u.SPK1 !== undefined) gl.uniform3f(u.SPK1, c.SPK1[0], c.SPK1[1], c.SPK1[2]);
      if (u.SPKI !== undefined) gl.uniform2f(u.SPKI, c.SPKI[0], c.SPKI[1]);
      if (u.HITP !== undefined) gl.uniform3f(u.HITP, 0.0, -1.42, 0.42);
      if (u.SHM !== undefined) gl.uniform1i(u.SHM, 0);
      if (u.SH_TAPS !== undefined) gl.uniform1i(u.SH_TAPS, this.shTaps);
      if (u.FAST_SHADE !== undefined) gl.uniform1i(u.FAST_SHADE, this.fastShade ? 1 : 0);
    }

    render(tRaw) {
      const gl = this.gl;
      const t = ((tRaw % T_END) + T_END) % T_END;
      const tp = t > 0.9 && t < 13.0 ? Math.floor(t * POSE + 1e-6) / POSE : t;

      const th = this.spin.at(t);
      const { eye, tgt } = this.cam.at(t);
      const VP = mat4Mul(perspective(this.FOV, W / H, 0.1, 60), lookAt(eye, tgt));
      const L = this.light;
      const LVP = mat4Mul(
        ortho(2.7, 0.1, 14),
        lookAt([L[0] * 7, -0.1 + L[1] * 7, L[2] * 7], [0, -0.1, 0])
      );
      const headT = this.sway.head(t);
      const herow = rotY(vAdd(this.bq.hero, vScale(headT, LIVE)), th);
      const s0 = this.sparks.at(0, t);
      const s1 = this.sparks.at(1, t);

      let heart = 0.17 * sm((t - 7.3) / 2.0) * (1 - sm((t - T_BURN - 1.0) / 1.2));
      for (const b of BEATS) {
        heart += 0.085 * (
          Math.exp(-Math.pow((t - b) / 0.085, 2)) +
          0.5 * Math.exp(-Math.pow((t - b - 0.24) / 0.10, 2))
        );
      }
      heart += 0.16 * sm((t - T_DIVE + 0.08) / 0.08) * Math.exp(-Math.max(0, t - T_DIVE) / 0.45);
      const flash = t >= T_HIT ? Math.exp(-(t - T_HIT) / 0.075) : 0.0;

      const PXU = this.renderH / 2 / Math.tan(rad(this.FOV) / 2);
      const real = {
        T: t, TH: th, TH0: this.spin.at(0),
        VP, LVP, PXU, EYE: eye,
        SPK0: s0, SPK1: s1,
        SPKI: [0.30 * s0[3] + flash, 0.26 * s1[3] + flash],
      };
      const posed = Object.assign({}, real, { T: tp });

      this._bindDataTextures();
      this._unbindSamplers();

      // ---- 1. Shadow Pass ----
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);

      const solid = t > T_HIT && t < 14.3;
      const updateShadow = !solid || (this.frameCounter % this.shadowSkip === 0);
      this.frameCounter++;
      if (updateShadow) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shFBO);
        gl.viewport(0, 0, this.shadowSize, this.shadowSize);
        gl.clearDepth(1.0);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        if (solid) {
          gl.useProgram(this.pShadow.prog);
          this._setCommonUniforms(this.pShadow, posed);
          for (const m of this.meshes) {
            gl.bindVertexArray(m.vao);
            gl.drawElementsInstanced(gl.TRIANGLES, m.indexCount, gl.UNSIGNED_INT, 0, m.instanceCount);
          }
        }
      }

      // ---- 2. Main Geometry Pass ----
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.mainFBO);
      gl.viewport(0, 0, this.renderW, this.renderH);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (solid) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.shmTex);
        gl.useProgram(this.pMesh.prog);
        this._setCommonUniforms(this.pMesh, posed);
        for (const m of this.meshes) {
          gl.bindVertexArray(m.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, m.indexCount, gl.UNSIGNED_INT, 0, m.instanceCount);
        }
      }

      // ---- 3. Compose Pass (studio halo in background) ----
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.comp0FBO);
      gl.viewport(0, 0, this.renderW, this.renderH);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.hdr);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.hdr2);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.dep);

      const scr = (p, k) => {
        const c = mat4MulVec4(VP, p[0], p[1], p[2], 1.0);
        return [c[0] / c[3] / 2 + 0.5, c[1] / c[3] / 2 + 0.5, k];
      };
      const lh = scr(herow, sm((t - T_LIGHT) / 2.0));
      const fireAmt = sm((t - T_BURN) / 1.2) * (1 - sm((t - 11.2) / 1.8));
      const smokeAmt = sm((t - 0.6) / 2.2) * (1 - sm((t - 12.4) / 1.6)) *
        (STUDIO + (STUDIO_LIT - STUDIO) * sm((t - T_LIGHT) / 2.0));

      gl.useProgram(this.pCompose.prog);
      gl.uniform1i(this.pCompose.u.S, 0);
      gl.uniform1i(this.pCompose.u.G, 1);
      gl.uniform1i(this.pCompose.u.D, 2);
      gl.uniform3f(this.pCompose.u.LH, lh[0], lh[1], lh[2]);
      gl.uniform1f(this.pCompose.u.FIRE, fireAmt);
      gl.uniform1f(this.pCompose.u.SMOKE, smokeAmt);
      gl.bindVertexArray(this.quadVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---- 4. Particle Light Layer ----
      this._unbindSamplers();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.litFBO);
      gl.viewport(0, 0, this.renderW, this.renderH);
      gl.depthMask(false);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      const drawCloud = (prog, cloud, wrapVal = null) => {
        gl.useProgram(prog.prog);
        this._setCommonUniforms(prog, real);
        if (wrapVal !== null && prog.u.WRAP !== undefined) gl.uniform1f(prog.u.WRAP, wrapVal);
        gl.bindVertexArray(cloud.vao);
        gl.drawArrays(gl.POINTS, 0, cloud.count);
      };

      drawCloud(this.pTrail, this.trailCloud);
      if (t >= T_HIT && t < T_DIVE + 1.2) {
        drawCloud(this.pFly, this.flyCloud);
        drawCloud(this.pBurst, this.burstCloud);
      }
      if (t > T_BURN - 0.5) drawCloud(this.pAsh, this.ashCloud, 0.0);
      if (t < 0.6) drawCloud(this.pAsh, this.ashCloud, T_END);

      gl.depthMask(true);
      if (this.useResolve) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, this.litTex);
        gl.generateMipmap(gl.TEXTURE_2D);
      }

      // ---- 5. Pixelizer Pass (270x480 big pixel grid anchored to hero lily) ----
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      const C = this.cellSize;
      const px = (p) => {
        const c = mat4MulVec4(VP, p[0], p[1], p[2], 1.0);
        return [
          (c[0] / c[3] / 2 + 0.5) * this.renderW,
          (c[1] / c[3] / 2 + 0.5) * this.renderH,
          c[2] / c[3] / 2 + 0.5,
        ];
      };
      const headTp = this.sway.head(tp);
      const an = px(rotY(vAdd(this.bq.hero, vScale(headTp, LIVE)), th));
      const near = (t < 2.2 || t > 12.3) ? Math.max(0.0, 11.0 / vNorm(vSub(eye, tgt)) - 1.0) : 0.0;
      const hc = px([0, -1.42, 0.42]);
      const h0 = px(s0);
      const h1 = px(s1);
      const stepAn = this.useResolve ? 2 : 1;
      const anchX = C > 1 ? modPos(Math.round(an[0] / stepAn) * stepAn, C) - C : 0;
      const anchY = C > 1 ? modPos(Math.round(an[1] / stepAn) * stepAn, C) - C : 0;
      const lvY = 0.030 * Math.pow(1 + near, 1.7) + 0.030 * sm((t - T_BURN) / 0.8) * (1 - sm((t - 12.0) / 0.8));

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.comp1FBO);
      gl.viewport(0, 0, this.pixelW, this.pixelH);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.comp0Tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.hdr2);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.dep);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.litTex);

      gl.useProgram(this.pPixel.prog);
      const pu = this.pPixel.u;
      gl.uniform1i(pu.S, 0);
      gl.uniform1i(pu.G, 1);
      gl.uniform1i(pu.D, 2);
      gl.uniform1i(pu.P, 3);
      gl.uniform1i(pu.CELL, C);
      gl.uniform1i(pu.PMIP, this.useResolve ? 1 : 0);
      gl.uniform1i(pu.LOW_GRID, this.lowGrid ? 1 : 0);
      gl.uniform2i(pu.ANCH, anchX, anchY);
      gl.uniform1f(pu.PULSE, Math.min(1.0, heart * 9));
      gl.uniform1f(pu.TT, t);
      gl.uniform1f(pu.ASH, t > T_BURN - 0.2 && t < T_OUT - 0.1 ? 1.0 : 0.0);
      gl.uniform1f(pu.HAS_AURA, t > T_LIGHT - 0.1 && t < 12.6 ? 1.0 : 0.0);
      gl.uniform2f(pu.LV, 0.80, lvY);
      gl.uniform2f(pu.BEAT, BEATS[0], BEATS[1]);
      gl.uniform3f(pu.HC, hc[0], hc[1], hc[2]);
      gl.uniform1f(pu.BIG, 1.0 + 0.75 * near);
      gl.uniform1f(pu.RING, t - T_HIT > 0 && t - T_HIT < 0.42 ? (t - T_HIT) / 0.42 : 0.0);
      gl.uniform4f(pu.H0, h0[0], h0[1], h0[2], s0[3]);
      gl.uniform4f(pu.H1, h1[0], h1[1], h1[2], s1[3]);
      gl.bindVertexArray(this.quadVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ---- 6. Hero Heart Soft Flare ----
      this._unbindSamplers();
      if (heart > 0.003) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.flareManualDep ? this.comp1FBO : this.comp1LitFBO);
        gl.viewport(0, 0, this.pixelW, this.pixelH);
        if (this.flareManualDep) {
          gl.disable(gl.DEPTH_TEST);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.dep);
        } else {
          gl.enable(gl.DEPTH_TEST);
          gl.depthMask(false);
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);

        const diff = vSub(eye, herow);
        const d = vNorm(diff);
        const fx = herow[0] + (diff[0] / d) * 0.6;
        const fy = herow[1] + (diff[1] / d) * 0.6;
        const fz = herow[2] + (diff[2] / d) * 0.6;
        const fw = (0.85 * (d - 0.6)) / d;
        const pxuFlare = this.pixelH / 2 / Math.tan(rad(this.FOV) / 2);

        gl.useProgram(this.pFlare.prog);
        gl.uniformMatrix4fv(this.pFlare.u.VP, true, VP);
        gl.uniform1f(this.pFlare.u.PXU, pxuFlare);
        gl.uniform2f(this.pFlare.u.RES, this.pixelW, this.pixelH);
        gl.uniform4f(this.pFlare.u.uPos, fx, fy, fz, fw);
        gl.uniform3f(this.pFlare.u.uCol, 1.0 * 4.2 * heart, 0.30 * 4.2 * heart, 0.07 * 4.2 * heart);
        gl.uniform1i(this.pFlare.u.uDep, 0);
        gl.uniform1i(this.pFlare.u.uDepScale, this.flareManualDep ? C : 0);
        gl.bindVertexArray(this.flareVAO);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (!this.flareManualDep) gl.depthMask(true);
      }

      // ---- 7. Post-processing: Resolve + Bloom Pyramid + Final ACES ----
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(this.quadVAO);

      let sceneTex = this.comp1Tex;
      let glowTex = this.glowpTex;

      if (this.useResolve) {
        const ss = Math.round(this.scale);
        gl.useProgram(this.pResolve.prog);
        gl.uniform1i(this.pResolve.u.S, 0);
        gl.uniform1i(this.pResolve.u.SS, ss);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.resFBO);
        gl.viewport(0, 0, W, H);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.comp1Tex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.res2FBO);
        gl.viewport(0, 0, W, H);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.glowpTex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        sceneTex = this.resTex;
        glowTex = this.res2Tex;
      }

      // Downsample chain
      gl.useProgram(this.pDown.prog);
      gl.uniform1i(this.pDown.u.S, 0);
      gl.uniform1f(this.pDown.u.TH_, 0.0);
      let srcTex = glowTex;
      for (let i = 0; i < this.mips.length; i++) {
        const m = this.mips[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
        gl.viewport(0, 0, m.w, m.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        srcTex = m.tex;
      }

      // Additive upsample chain
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.pUp.prog);
      gl.uniform1i(this.pUp.u.S, 0);
      for (let i = this.mips.length - 1; i > 0; i--) {
        const dst = this.mips[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
        gl.viewport(0, 0, dst.w, dst.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.mips[i].tex);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // Final ACES composite to canvas
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.outW, this.outH);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.mips[0].tex);
      const warm = sm((t - 0.3) / 2.5) * (1 - sm((t - 12.0) / 1.8));
      gl.useProgram(this.pFinal.prog);
      gl.uniform1i(this.pFinal.u.S, 0);
      gl.uniform1i(this.pFinal.u.B, 1);
      gl.uniform1f(this.pFinal.u.BLOOM, 0.11);
      gl.uniform1f(this.pFinal.u.WARM, 0.35 + 0.65 * warm);
      gl.uniform2f(this.pFinal.u.CEN, 0.5, 0.52);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  FL.PRESETS = PRESETS;
  FL.FlameLilyRenderer = FlameLilyRenderer;
})(window.FlameLily);
