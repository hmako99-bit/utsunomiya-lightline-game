(async () => {
  const T = THREE, BOOT = window.LRT_BOOT || { step: async () => {}, models: {}, finish() {} };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const REAL = window.LRT_ROUTE;
  // =========================================================================
  // 1. 路線データ：直線＋円弧で組んだ線形（1 unit = 1 m、東=+X、南=+Z）
  //    宇都宮駅東口は南向きに発車 → 半径25mで左へ90度 → 鬼怒通りを東へ
  // =========================================================================
  const WAYPOINTS = [ // [x, z, その角の曲線半径 m]
    [0, 0], [0, 103, 25], [1150, 103, 900], [2830, 240, 260], [3560, 600, 320], [4450, 720, 700],
    [6050, 1130, 500], [7100, 1290, 400], [7760, 1290, 60], [7600, 90, 300], [7640, -640, 70],
    [9300, -900, 700], [10020, -1010, 70], [9860, -2500, 260], [10040, -3700]
  ];
  const TARGET_LEN = REAL.S0 + (REAL.H.length - 1) * 10; // 終点の先の道まで含む長さ
  const TRACK_END = 14526; // 線路はここまで。その先は道路だけが続く
  const RP = []; // 1mごとの {x, z, h(連続方位)}
  {
    const push = (x, z) => RP.push({ x, z, h: 0 });
    let carry = 0, cx = WAYPOINTS[0][0], cz = WAYPOINTS[0][1];
    push(cx, cz);
    const walkLine = (x1, z1) => {
      const L = Math.hypot(x1 - cx, z1 - cz), dx = (x1 - cx) / L, dz = (z1 - cz) / L;
      let d = 1 - carry;
      for (; d <= L; d += 1) push(cx + dx * d, cz + dz * d);
      carry = L - (d - 1); cx = x1; cz = z1;
    };
    for (let i = 1; i < WAYPOINTS.length; i++) {
      const [px, pz, R] = WAYPOINTS[i];
      if (!R) { walkLine(px, pz); break; }
      const [ax, az] = WAYPOINTS[i - 1], [bx, bz] = WAYPOINTS[i + 1];
      const l1 = Math.hypot(px - ax, pz - az), l2 = Math.hypot(bx - px, bz - pz);
      const u1 = [(px - ax) / l1, (pz - az) / l1], u2 = [(bx - px) / l2, (bz - pz) / l2];
      const cr = u1[0] * u2[1] - u1[1] * u2[0], ang = Math.atan2(cr, u1[0] * u2[0] + u1[1] * u2[1]);
      const tl = R * Math.tan(Math.abs(ang) / 2), sg = Math.sign(ang);
      walkLine(px - u1[0] * tl, pz - u1[1] * tl);
      const ox = cx - u1[1] * R * sg, oz = cz + u1[0] * R * sg;
      const a0 = Math.atan2(cz - oz, cx - ox), arcL = R * Math.abs(ang);
      let d = 1 - carry;
      for (; d <= arcL; d += 1) push(ox + Math.cos(a0 + sg * d / R) * R, oz + Math.sin(a0 + sg * d / R) * R);
      carry = arcL - (d - 1);
      cx = ox + Math.cos(a0 + ang) * R; cz = oz + Math.sin(a0 + ang) * R;
    }
    // 終端は直線のまま公式営業キロ（14.5km）に合わせる
    const n = RP.length, ex = RP[n - 1].x - RP[n - 2].x, ez = RP[n - 1].z - RP[n - 2].z;
    while (RP.length < TARGET_LEN + 1) { const l = RP[RP.length - 1]; push(l.x + ex, l.z + ez); }
    RP.length = TARGET_LEN + 1;
    let prev = null;
    for (let i = 0; i < RP.length; i++) {
      const a = RP[Math.max(0, i - 1)], b = RP[Math.min(RP.length - 1, i + 1)];
      let h = Math.atan2(-(b.z - a.z), b.x - a.x);
      if (prev !== null) { while (h - prev > Math.PI) h -= 2 * Math.PI; while (h - prev < -Math.PI) h += 2 * Math.PI; }
      RP[i].h = prev = h;
    }
  }
  const ROUTE_LEN = TARGET_LEN;
  { // 陽東キャンパス〜鬼怒川の先は実際の線形（10mごとの方位）に置き換える
    const a = REAL.S0, z = a + (REAL.H.length - 1) * 10, sm = x => x * x * (3 - 2 * x), at = i => { const q = clamp((i - a) / 10, 0, REAL.H.length - 1.001), k = Math.floor(q); return REAL.H[k] + (REAL.H[k + 1] - REAL.H[k]) * (q - k); };
    const h0 = RP.map(p => p.h), w = i => sm(clamp((i - a + 50) / 50, 0, 1));
    for (let i = a - 50; i <= z; i++) RP[i].h = h0[i] + (at(i) - h0[i]) * w(i);
    for (let i = a - 50; i < RP.length - 1; i++) { const h = (RP[i].h + RP[i + 1].h) / 2; RP[i + 1].x = RP[i].x + Math.cos(h); RP[i + 1].z = RP[i].z - Math.sin(h); }
  }

  const REAL_STATIONS = [
    ['01', '宇都宮駅東口', 0.0], ['02', '東宿郷', 0.4], ['03', '駅東公園前', 0.8], ['04', '峰', 1.5],
    ['05', '陽東3丁目', 2.1], ['06', '宇都宮大学陽東キャンパス', 2.8], ['07', '平石', 3.7], ['08', '平石中央小学校前', 4.2],
    ['09', '飛山城跡', 6.1], ['10', '清陵高校前', 7.4], ['11', '清原地区市民センター前', 8.2], ['12', 'グリーンスタジアム前', 9.0],
    ['13', 'ゆいの杜西', 10.7], ['14', 'ゆいの杜中央', 11.2], ['15', 'ゆいの杜東', 11.7], ['16', '芳賀台', 12.4],
    ['17', '芳賀町工業団地管理センター前', 12.9], ['18', 'かしの森公園前', 13.8], ['19', '芳賀・高根沢工業団地', 14.5]
  ];
  // 停留場の位置[下り, 上り]。09以降は地図データの停止位置（交差点をはさんで上下のホームがずれる所がある）
  const STOP_AT = { '09': [6087, 6087], 10: [7364, 7364], 11: [8176, 8176], 12: [8898, 9154], 13: [10702, 10604], 14: [11216, 11130], 15: [11736, 11646], 16: [12452, 12348], 17: [12846, 12846], 18: [13794, 13794], 19: [14506, 14506] };
  const RUN = { dir: 1 };
  const STATIONS = REAL_STATIONS.map(([code, name, km]) => ({ code, name, km, sd: STOP_AT[code] || [30 + km * 1000, 30 + km * 1000], get s() { return this.sd[RUN.dir > 0 ? 0 : 1]; } }));

  // 高さ：峰立体(国道4号)、平出高架橋、鬼怒川橋梁、国道408号の高架、野高谷の高架、芳賀の坂
  const smooth = x => x * x * (3 - 2 * x);
  const grade = x => { const m = 1 / 0.85; return x < 0.15 ? m * x * x / 0.3 : x > 0.85 ? 1 - m * (1 - x) * (1 - x) / 0.3 : m * (x - 0.075); }; // 一定勾配＋縦曲線
  const hump = (s, a, b, c, d, h, lin) => { const f = lin ? grade : smooth; return s <= a || s >= d ? 0 : s < b ? h * f((s - a) / (b - a)) : s > c ? h * f((d - s) / (d - c)) : h; };
  const VIADUCTS = [
    [930, 1120, 1240, 1430, 6.5], [3150, 3338, 3424, 3602, 6.4, 1], [4540, 4850, 5560, 5920, 11, 1],
    [6430, 6605, 6790, 6970, 6.8, 1], [9870, 10060, 10440, 10578, 6.2, 1]
  ];
  // 峰立体：LRTと片側1車線の車道だけが陸橋を渡り、側道と歩道は地上のまま
  const OVER = { a: 930, b: 1430, c: 1180 };
  const inOver = s => s > OVER.a && s < OVER.b;
  const DECK_W = 7.45;
  const HILL = [13185, 13400, 13470, 13690, -10, 1], DALE = [6120, 6190, 6290, 6350, -6]; // 芳賀の谷（標高データより）と飛山の小さな谷
  const terrainY = s => hump(s, ...HILL) + hump(s, ...DALE);
  const deckY = s => VIADUCTS.reduce((m, v) => Math.max(m, hump(s, ...v)), 0) - hump(s, ...DALE);
  const railY = s => terrainY(s) + deckY(s);
  const surfY = (s, lat) => Math.abs(lat) > DECK_W && inOver(s) ? terrainY(s) : railY(s);

  function sampleRoute(sRaw, lat = 0) {
    const s = clamp(sRaw, 0, ROUTE_LEN), i = Math.min(ROUTE_LEN - 1, Math.floor(s)), f = s - i;
    const a = RP[i], b = RP[i + 1], heading = a.h + (b.h - a.h) * f;
    const nx = Math.sin(heading), nz = Math.cos(heading); // 進行方向の右側
    const ov = sRaw - s; // 終端より先は直線で延長
    return {
      x: a.x + (b.x - a.x) * f + nx * lat + Math.cos(heading) * ov,
      z: a.z + (b.z - a.z) * f + nz * lat - Math.sin(heading) * ov,
      y: surfY(s, lat), heading, nx, nz
    };
  }

  // 日本は左側通行：下り(芳賀方面)が左の線路
  const LANE_LRT_MAIN = -1.75, LANE_LRT_OPP = 1.75;
  const LANES = [7.2, 10.3], SIDEWALK = 14.3;
  const TRAM_HALF = 14.75;

  // 区間の性格
  const isStreet = s => (s >= 119 && s < 3150) || s >= 10585;
  const isSide = s => s >= 7240 && s < 9890; // 清原：道路のわきを走る
  const zoneOf = s => s < 119 ? 'terminus' : s < 900 ? 'downtown' : s < 3150 ? 'city' : s < 7180 ? 'rural' : s < 10585 ? 'industry' : s < 12050 ? 'suburb' : 'industry';
  const roadName = s => s < 119 ? '宇都宮駅東口' : inOver(s) ? '峰立体（国道4号の陸橋）' : s < 3150 ? '鬼怒通り' : s < 3602 ? '平出高架橋（鬼怒通りを越える）' : s > 3862 && s < 3930 ? '新4号国道の下' : s < 4540 ? '平石 専用軌道' : s < 5820 ? '鬼怒川橋梁' : s < 7240 ? (s > 6430 && s < 6970 ? '飛山城通りの上' : '飛山 専用軌道') : s < 9890 ? '清原工業団地' : s < 10585 ? '野高谷 高架橋' : s < 12050 ? 'ゆいの杜' : s < 13185 ? '芳賀・高根沢工業団地' : s < 13690 ? '芳賀の谷越えの坂' : s < TRACK_END ? '芳賀・高根沢工業団地' : '終点の先の道';

  // 曲線の速度制限。駅東口のR25=15km/hは宇都宮市の公表資料の値、ほかはゲーム上の設定値
  const LIMIT_ZONES = [];
  {
    let i = 0;
    while (i < ROUTE_LEN - 1) {
      const k = Math.abs(RP[i + 1].h - RP[i].h);
      if (k > 1 / 82) {
        let j = i; while (j < ROUTE_LEN - 1 && Math.abs(RP[j + 1].h - RP[j].h) > 1 / 95) j++;
        const R = (j - i) / Math.abs(RP[j].h - RP[i].h), left = RP[j].h > RP[i].h;
        LIMIT_ZONES.push({ s0: i, s1: j, kmh: R < 30 ? 15 : R < 45 ? 20 : 25, R: Math.round(R / 5) * 5, left, hit: false });
        i = j;
      }
      i++;
    }
  }

  // =========================================================================
  // 2. WEB AUDIO ENGINE (MOTOR HUM, GERMAN TRAM BELL/HORN, DOOR CHIME)
  // =========================================================================
  let audioCtx = null, motorOsc = null, motorGain = null, soundEnabled = true;
  function ensureAudio() {
    if (!soundEnabled) return;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      motorOsc = audioCtx.createOscillator();
      motorGain = audioCtx.createGain();
      motorOsc.type = 'sawtooth';
      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 340;
      motorOsc.frequency.value = 70;
      motorGain.gain.value = 0;
      motorOsc.connect(lp); lp.connect(motorGain); motorGain.connect(audioCtx.destination);
      motorOsc.start();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }
  function playTramBell() {
    if (!soundEnabled) return;
    ensureAudio(); if (!audioCtx) return;
    const now = audioCtx.currentTime;
    // Authentic German Strassenbahn double ding-ding!
    [0, 0.22].forEach(d => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(1180, now + d);
      g.gain.setValueAtTime(0.001, now + d);
      g.gain.linearRampToValueAtTime(0.12, now + d + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + d + 0.36);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(now + d); o.stop(now + d + 0.38);
    });
  }
  function playChime(open) {
    if (!soundEnabled) return;
    ensureAudio(); if (!audioCtx) return;
    const now = audioCtx.currentTime;
    (open ? [784, 659.25] : [659.25, 784]).forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, now + i * 0.14);
      g.gain.setValueAtTime(0.001, now + i * 0.14);
      g.gain.linearRampToValueAtTime(0.09, now + i * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.34);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(now + i * 0.14); o.stop(now + i * 0.14 + 0.36);
    });
  }
  function playFanfare(good) {
    if (!soundEnabled) return;
    ensureAudio(); if (!audioCtx) return;
    const now = audioCtx.currentTime;
    (good ? [523, 659, 784, 1046] : [210, 185]).forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = good ? 'triangle' : 'sawtooth'; o.frequency.setValueAtTime(f, now + i * 0.1);
      g.gain.setValueAtTime(0.001, now + i * 0.1);
      g.gain.linearRampToValueAtTime(0.08, now + i * 0.1 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.32);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(now + i * 0.1); o.stop(now + i * 0.1 + 0.36);
    });
  }

  // =========================================================================
  // 3. THREE.JS RENDERER, SCENE, CAMERA & SMOOTH ORBIT CONTROLS
  // =========================================================================
  await BOOT.step(0.02, '線路データを準備中');
  const viewport = document.getElementById('viewport');
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.physicallyCorrectLights = true;
  viewport.appendChild(renderer.domElement);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(42, 1, 0.4, 1700);

  class SmoothOrbitControls {
    constructor(cam, dom) {
      this.camera = cam; this.target = new T.Vector3();
      this._sph = new T.Spherical(); this._d = new T.Spherical();
      this._scale = 1; this._off = new T.Vector3();
      this._ptrs = new Map(); this._prev = 0; this._drag = false;
      this._lx = 0; this._ly = 0;
      dom.addEventListener('pointerdown', e => {
        ensureAudio(); dom.setPointerCapture(e.pointerId);
        this._ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this._ptrs.size === 1) { this._drag = true; this._lx = e.clientX; this._ly = e.clientY; }
        else if (this._ptrs.size === 2) {
          this._drag = false; const p = [...this._ptrs.values()];
          this._prev = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        }
      });
      dom.addEventListener('pointermove', e => {
        if (!this._ptrs.has(e.pointerId)) return;
        this._ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this._ptrs.size === 1 && this._drag) {
          const dx = e.clientX - this._lx, dy = e.clientY - this._ly;
          this._lx = e.clientX; this._ly = e.clientY;
          const h = dom.clientHeight || window.innerHeight;
          this._d.theta -= (2 * Math.PI * dx) / h * 0.85;
          this._d.phi   -= (2 * Math.PI * dy) / h * 0.85;
        } else if (this._ptrs.size === 2) {
          const p = [...this._ptrs.values()];
          const dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
          if (this._prev > 0 && dist > 0) this._scale *= this._prev / dist;
          this._prev = dist;
        }
      });
      const end = e => {
        this._ptrs.delete(e.pointerId);
        if (this._ptrs.size < 2) this._prev = 0;
        if (this._ptrs.size === 1) {
          const p = [...this._ptrs.values()][0]; this._drag = true; this._lx = p.x; this._ly = p.y;
        } else this._drag = false;
      };
      dom.addEventListener('pointerup', end); dom.addEventListener('pointercancel', end);
      dom.addEventListener('wheel', e => {
        e.preventDefault();
        const f = Math.pow(0.95, Math.min(4, Math.abs(e.deltaY) / 40));
        this._scale *= e.deltaY > 0 ? 1 / f : f;
      }, { passive: false });
    }
    update() {
      this._off.copy(this.camera.position).sub(this.target);
      this._sph.setFromVector3(this._off);
      this._sph.theta += this._d.theta * 0.09; this._sph.phi += this._d.phi * 0.09;
      this._d.theta *= 0.91; this._d.phi *= 0.91;
      this._sph.phi = clamp(this._sph.phi, 0.08, Math.PI * 0.488);
      this._sph.radius = clamp(this._sph.radius * this._scale, 0.8, 110);
      this._scale = 1;
      this._off.setFromSpherical(this._sph);
      this.camera.position.copy(this.target).add(this._off);
      this.camera.lookAt(this.target);
    }
  }
  const controls = new SmoothOrbitControls(camera, renderer.domElement);

  // =========================================================================
  // =========================================================================
  // 4. 素材・テクスチャ・ジオメトリ結合
  // =========================================================================
  const col = hex => new T.Color(hex).convertSRGBToLinear();
  const std = (hex, metalness, roughness, extra = {}) =>
    new T.MeshStandardMaterial(Object.assign({ color: col(hex), metalness, roughness }, extra));
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  function toTex(c, repeat = true) {
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = maxAniso;
    if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Noto Sans JP","Noto Sans CJK JP","IPAGothic",sans-serif';

  // 色むら＋粒のある路面テクスチャ
  function grain(base, amp, n, size, extra) {
    const [c, x] = makeCanvas(256, 256), r = rng(n + size * 7);
    x.fillStyle = base; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 26; i++) { // 継ぎ目が出ないよう端で折り返す
      const px = r() * 256, py = r() * 256, q = 24 + r() * 50, a = amp * 0.16;
      for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
        const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, q);
        const w = i % 2 ? '255,255,255' : '0,0,0';
        g.addColorStop(0, `rgba(${w},${a})`); g.addColorStop(1, `rgba(${w},0)`);
        x.fillStyle = g; x.fillRect(px + ox - q, py + oy - q, q * 2, q * 2);
      }
    }
    for (let i = 0; i < n; i++) {
      x.fillStyle = r() < 0.5 ? `rgba(255,255,255,${r() * amp})` : `rgba(0,0,0,${r() * amp})`;
      x.fillRect(r() * 256, r() * 256, size * (0.5 + r()), size * (0.5 + r()));
    }
    if (extra) extra(x, r);
    return toTex(c);
  }
  const texAsphalt = grain('#5b5d60', 0.16, 5200, 1.6);
  const texBed = grain('#9a978f', 0.10, 2600, 2, x => { // 樹脂固定軌道のコンクリート
    x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(0, 0, 256, 2); x.fillRect(0, 128, 256, 1.5);
  });
  const texBallast = grain('#857d72', 0.42, 9000, 4, (x, r) => {
    for (let y = 0; y < 256; y += 32) for (const px of [16, 144]) { // 上下線の枕木
      x.fillStyle = '#b3aea4'; x.fillRect(px, y + 8, 96, 13);
      x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(px, y + 21, 96, 3);
    }
  });
  const texPave = grain('#b3aba0', 0.07, 1500, 3, (x, r) => {
    for (let y = 0; y < 8; y++) for (let i = 0; i < 4; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? '255,240,220' : '60,45,35'},${r() * 0.12})`;
      x.fillRect(i * 64 + (y % 2) * 32, y * 32, 64, 32);
    }
    x.fillStyle = 'rgba(50,42,36,.34)';
    for (let y = 0; y < 8; y++) { x.fillRect(0, y * 32, 256, 1.6); for (let i = 0; i < 4; i++) x.fillRect((i * 64 + (y % 2) * 32), y * 32, 1.6, 32); }
  });
  const texGrass = grain('#6d8449', 0.20, 9000, 2.4);
  const texSoil = grain('#c4c3bd', 0.10, 3000, 2);
  const texField = grain('#ffffff', 0.16, 1800, 2.5, x => { x.fillStyle = 'rgba(40,50,10,.30)'; for (let i = 0; i < 256; i += 16) x.fillRect(i, 0, 6, 256); });
  const texWater = grain('#41626c', 0.10, 0, 2, (x, r) => { for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '10,40,50'},${r() * 0.10})`; x.fillRect(r() * 256, r() * 256, 10 + r() * 30, 1 + r()); } });

  // 建物の外壁：色テクスチャ＋夜の窓明かり。1枚 = 4スパン×4階（約13m角）
  function facade(draw) {
    const S = 512, [c, x] = makeCanvas(S, S), [e, g] = makeCanvas(S, S), r = rng(draw.length * 31 + facade.n++), [hc, hx] = makeCanvas(S, S); // hc: R=凹凸 G=粗さ
    hx.fillStyle = 'rgb(255,215,0)'; hx.fillRect(0, 0, S, S);
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    const win = (px, py, w, h, o = {}) => {
      const gr = x.createLinearGradient(0, py, 0, py + h);
      gr.addColorStop(0, o.a || '#8fb0c4'); gr.addColorStop(0.45, o.b || '#4a6272'); gr.addColorStop(1, o.c || '#2c3a45');
      x.fillStyle = gr; x.fillRect(px, py, w, h);
      if (r() < 0.55) { x.fillStyle = `rgba(238,232,218,${0.25 + r() * 0.4})`; const cw = w * (0.2 + r() * 0.35); x.fillRect(px, py, cw, h); }
      x.fillStyle = 'rgba(255,255,255,.18)'; x.beginPath(); x.moveTo(px + w * 0.5, py); x.lineTo(px + w * 0.8, py); x.lineTo(px + w * 0.45, py + h); x.lineTo(px + w * 0.15, py + h); x.fill();
      x.strokeStyle = o.f || '#c9ced2'; x.lineWidth = 3; x.strokeRect(px, py, w, h);
      if (o.m !== 0) { x.fillStyle = o.f || '#c9ced2'; x.fillRect(px + w / 2 - 1.5, py, 3, h); }
      hx.fillStyle = 'rgb(190,200,0)'; hx.fillRect(px - 2, py - 2, w + 4, h + 4); hx.fillStyle = 'rgb(20,20,0)'; hx.fillRect(px + 3, py + 3, w - 6, h - 6); if (o.m !== 0) { hx.fillStyle = 'rgb(170,170,0)'; hx.fillRect(px + w / 2 - 2, py, 4, h); }
      if (r() < (o.lit ?? 0.5)) { g.fillStyle = ['#ffd99a', '#ffe9c4', '#fff4dd', '#f7c777'][r() * 4 | 0]; g.globalAlpha = 0.5 + r() * 0.5; g.fillRect(px + 2, py + 2, w - 4, h - 4); g.globalAlpha = 1; }
    };
    draw(x, win, r, S);
    const map = toTex(c), em = toTex(e), rg = toTex(hc); rg.encoding = T.LinearEncoding;
    return new T.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, roughness: 1, metalness: 0.02, roughnessMap: rg, bumpMap: rg, bumpScale: 0.09 });
  }
  facade.n = 1;
  const wall = (x, S, a) => { x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, S, S); for (let i = 0; i < 24; i++) { x.fillStyle = `rgba(90,80,70,${a * (i % 5) / 5})`; x.fillRect((i * 83) % S, 0, 5, S); } };
  const FAC = {
    // マンション：手すり壁とベランダの奥の掃き出し窓
    apart: facade((x, win, r, S) => {
      wall(x, S, 0.03);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const X = b * 128, Y = f * 128;
        x.fillStyle = '#7e7a74'; x.fillRect(X + 6, Y + 14, 116, 74);
        win(X + 14, Y + 20, 46, 68, { lit: 0.5 }); win(X + 68, Y + 20, 46, 68, { lit: 0.45 });
        x.fillStyle = 'rgba(0,0,0,.34)'; x.fillRect(X + 6, Y + 14, 116, 14);
        x.fillStyle = '#ece8df'; x.fillRect(X, Y + 84, 128, 38);
        x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(X, Y + 119, 128, 5);
        x.fillStyle = '#d5cfc3'; x.fillRect(X, Y, 6, 128);
        if (r() < 0.3) { x.fillStyle = ['#dfe7ee', '#e9c9b8', '#b8cbd9'][r() * 3 | 0]; x.fillRect(X + 24 + r() * 40, Y + 56, 30, 30); }
      }
    }),
    // ビジネスホテル：縦長の小窓
    hotel: facade((x, win, r, S) => {
      wall(x, S, 0.05);
      for (let f = 0; f < 4; f++) { for (let b = 0; b < 6; b++) win(b * 85.33 + 22, f * 128 + 30, 42, 66, { m: 0, lit: 0.6, f: '#77797c' }); x.fillStyle = 'rgba(0,0,0,.14)'; x.fillRect(0, f * 128, S, 3); }
      for (let b = 0; b < 6; b++) { x.fillStyle = 'rgba(70,58,48,.20)'; x.fillRect(b * 85.33 - 5, 0, 12, S); }
    }),
    // オフィス：横連窓
    office: facade((x, win, r, S) => {
      wall(x, S, 0.04);
      for (let f = 0; f < 4; f++) { for (let b = 0; b < 8; b++) win(b * 64 + 1, f * 128 + 36, 62, 60, { m: 0, lit: 0.42, f: '#8a9197' }); x.fillStyle = 'rgba(0,0,0,.20)'; x.fillRect(0, f * 128 + 98, S, 4); }
    }),
    // ガラスカーテンウォール
    glass: facade((x, win, r, S) => {
      x.fillStyle = '#5b6a72'; x.fillRect(0, 0, S, S);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 8; b++) {
        const q = r(); win(b * 64, f * 128 + 24, 64, 104, { m: 0, lit: 0.5, a: q < 0.5 ? '#b4c6cd' : '#9fb4bd', b: '#75898f', c: '#4c5d63', f: '#dbe3e7' });
        x.fillStyle = '#66757a'; x.fillRect(b * 64, f * 128, 64, 24);
      }
      x.fillStyle = '#dbe3e7'; for (let f = 0; f < 4; f++) x.fillRect(0, f * 128 + 22, S, 4);
    }),
    // 住宅・小規模店舗
    house: facade((x, win, r, S) => {
      x.fillStyle = '#f2ede2'; x.fillRect(0, 0, S, S);
      x.fillStyle = 'rgba(80,66,50,.13)'; for (let y = 0; y < S; y += 16) x.fillRect(0, y, S, 2);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 3; b++) { const w = b % 2 ? 52 : 80; win(b * 170 + 46, f * 128 + 34, w, 56, { lit: 0.5, f: '#6b6157' }); }
    }),
    // 工場：波板と高窓
    factory: facade((x, win, r, S) => {
      x.fillStyle = '#e8eaea'; x.fillRect(0, 0, S, S);
      for (let i = 0; i < S; i += 16) { x.fillStyle = 'rgba(0,0,0,.10)'; x.fillRect(i, 0, 4, S); x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(i + 8, 0, 3, S); }
      for (let b = 0; b < 4; b++) win(b * 128 + 14, 70, 100, 42, { lit: 0.6, f: '#8b9195' });
      x.fillStyle = 'rgba(0,0,0,.16)'; x.fillRect(0, 254, S, 4);
    }),
    // ライトキューブ／駅前の木質ルーバー
    louver: facade((x, win, r, S) => {
      x.fillStyle = '#3d3a37'; x.fillRect(0, 0, S, S);
      for (let f = 0; f < 4; f++) win(0, f * 128 + 26, S, 92, { m: 0, lit: 0.95, a: '#93b2c1', b: '#5e7d8d', c: '#41545f', f: '#565b5e' });
      for (let i = 0; i < 32; i++) { x.fillStyle = ['#b98a5a', '#a97a4c', '#c79a69', '#9d7148'][r() * 4 | 0]; if (i % 4 !== 3) x.fillRect(i * 16, 0, 8, S); }
      g4(x, S);
    })
  };
  // タイル張りのマンション：柱型と縦の窓列、小さなバルコニー
  FAC.brick = facade((x, win, r, S) => {
    x.fillStyle = '#d8c4ae'; x.fillRect(0, 0, S, S); for (let y = 0; y < S; y += 8) for (let q = 0; q < S; q += 24) { x.fillStyle = `rgba(${r() < 0.5 ? '96,62,44' : '255,244,226'},${r() * 0.16})`; x.fillRect(q + (y % 16 ? 12 : 0), y, 23, 7); }
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) { const X = b * 128, Y = f * 128; if (b % 2) { win(X + 22, Y + 30, 84, 58, { lit: 0.5, f: '#4a4642' }); x.fillStyle = '#4c4a48'; x.fillRect(X + 16, Y + 88, 96, 5); for (let i = 0; i < 12; i++) x.fillRect(X + 18 + i * 8, Y + 66, 2, 24); } else win(X + 38, Y + 26, 52, 74, { m: 0, lit: 0.5, f: '#4a4642' }); }
    x.fillStyle = 'rgba(70,46,34,.30)'; for (let b = 0; b < 4; b++) x.fillRect(b * 128 - 4, 0, 9, S);
  });
  // 横長の連続窓と白い帯
  FAC.ribbon = facade((x, win, r, S) => {
    x.fillStyle = '#f3f3f0'; x.fillRect(0, 0, S, S); for (let f = 0; f < 4; f++) { for (let b = 0; b < 4; b++) win(b * 128, f * 128 + 42, 128, 54, { lit: 0.45, a: '#86a7b8', b: '#3f5663', c: '#26343e', f: '#5a6268' }); x.fillStyle = '#d2d5d4'; x.fillRect(0, f * 128 + 96, S, 6); x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(0, f * 128 + 38, S, 4); }
  });
  // 大判パネルの外壁：目地と控えめな窓
  FAC.panel = facade((x, win, r, S) => {
    x.fillStyle = '#eceeed'; x.fillRect(0, 0, S, S); for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) { x.fillStyle = `rgba(60,72,80,${r() * 0.07})`; x.fillRect(b * 128, f * 128, 128, 128); if ((b + f * 3) % 4 === 1) win(b * 128 + 20, f * 128 + 40, 88, 44, { lit: 0.5, f: '#7d868b' }); }
    x.fillStyle = 'rgba(40,48,54,.34)'; for (let i = 0; i < 4; i++) { x.fillRect(i * 128, 0, 3, S); x.fillRect(0, i * 128, S, 3); }
  });
  // 波板
  const corrDraw = (x, win, r, S) => { x.fillStyle = '#eef0f0'; x.fillRect(0, 0, S, S); for (let i = 0; i < S; i += 16) { x.fillStyle = 'rgba(0,0,0,.17)'; x.fillRect(i, 0, 5, S); x.fillStyle = 'rgba(255,255,255,.6)'; x.fillRect(i + 8, 0, 3, S); } };
  FAC.corr = facade((x, win, r, S) => { corrDraw(x, win, r, S); for (let b = 0; b < 4; b++) win(b * 128 + 30, 60, 68, 30, { lit: 0.4, f: '#8b9195' }); x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(0, 380, S, 5); });
  FAC.corrBox = facade(corrDraw);
  function g4(x, S) { x.fillStyle = '#e9e4da'; for (let f = 0; f < 4; f++) x.fillRect(0, f * 128, S, 14); }

  await BOOT.step(0.48, '素材を準備中');
  // 看板アトラス（街なかの架空店舗。餃子の街なので餃子屋は多め）
  const SIGNS = [['餃子', '#c4161c', '#fff'], ['ぎょうざ', '#f6c700', '#8d0f12'], ['居酒屋', '#3a2016', '#ffd98a'], ['珈琲', '#4a2f20', '#f3e4cc'],
    ['歯科医院', '#ffffff', '#0a7f8c'], ['学習塾', '#0c4da2', '#fff'], ['薬局', '#0b9150', '#fff'], ['不動産', '#ff7a00', '#fff'],
    ['ラーメン', '#111111', '#ffcf2b'], ['駐車場 P', '#0a5bc4', '#fff'], ['美容室', '#f3eef0', '#4b3a44'], ['焼肉', '#6b0f10', '#ffe7c2'],
    ['ホテル', '#1b2a44', '#e8d9b0'], ['整骨院', '#eaf6e8', '#1f7a35'], ['カレー', '#e9b200', '#4b2100'], ['宇都宮餃子', '#ffffff', '#c4161c']];
  const signMat = (() => {
    const [c, x] = makeCanvas(1024, 512);
    SIGNS.forEach(([t, bg, fg], i) => {
      const X = (i % 4) * 256, Y = (i >> 2) * 128;
      x.fillStyle = bg; x.fillRect(X, Y, 256, 128); x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 6; x.strokeRect(X + 3, Y + 3, 250, 122);
      x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${Math.min(84, 226 / t.length)}px ${JP}`; x.fillText(t, X + 128, Y + 68);
    });
    const m = toTex(c, false);
    return new T.MeshStandardMaterial({ map: m, emissiveMap: m, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.5 });
  })();
  // 縦看板用：アトラスのセルを1文字ずつ縦に並べる
  const vSignMat = (() => {
    const [c, x] = makeCanvas(1024, 512);
    SIGNS.forEach(([t, bg, fg], i) => {
      const X = i * 64, ch = [...t.replace(' ', '')], h = Math.min(92, 480 / ch.length);
      x.fillStyle = bg; x.fillRect(X, 0, 64, 512); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 48px ${JP}`;
      ch.forEach((k, j) => x.fillText(k === 'ー' ? '｜' : k, X + 32, 256 + (j - (ch.length - 1) / 2) * h));
    });
    const m = toTex(c, false);
    return new T.MeshStandardMaterial({ map: m, emissiveMap: m, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.5 });
  })();

  // 葉：葉むらカードを束ねる
  const leafTex = (() => {
    const [c, x] = makeCanvas(256, 256), r = rng(77);
    for (let i = 0; i < 300; i++) {
      const a = r() * 6.283, d = Math.pow(r(), 0.62) * (84 + 34 * Math.sin(a * 5 + 1) * Math.cos(a * 3)), l = 30 + r() * 30;
      x.save(); x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); x.rotate(r() * 6.283);
      x.fillStyle = `hsl(${76 + r() * 26},${25 + r() * 14}%,${l}%)`; x.beginPath(); x.ellipse(0, 0, 13, 5.6, 0, 0, 6.283); x.fill(); x.restore();
    }
    return toTex(c, false);
  })();
  const leafMat = new T.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, vertexColors: true, side: T.DoubleSide, roughness: 0.9 });
  const leafDepth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map: leafTex, alphaTest: 0.45, side: T.DoubleSide });

  const radialTex = (inner, outer) => { const [c, x] = makeCanvas(128, 128); const g = x.createRadialGradient(64, 64, 4, 64, 64, 63); g.addColorStop(0, inner); g.addColorStop(1, outer); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return toTex(c, false); };
  const V = { vertexColors: true };
  const MAT = Object.assign({
    plain: new T.MeshStandardMaterial({ ...V, roughness: 0.82, metalness: 0.02 }),
    metal: new T.MeshStandardMaterial({ ...V, roughness: 0.42, metalness: 0.55 }),
    glassPane: new T.MeshStandardMaterial({ color: col('#bcd6e0'), transparent: true, opacity: 0.17, roughness: 0.06, metalness: 0.1, depthWrite: false, side: T.DoubleSide }),
    lamp: new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe2ae, emissiveIntensity: 0.1 }),
    asphalt: new T.MeshStandardMaterial({ ...V, map: texAsphalt, roughness: 0.93, metalness: 0 }),
    bed: new T.MeshStandardMaterial({ map: texBed, roughness: 0.9 }),
    ballast: new T.MeshStandardMaterial({ map: texBallast, roughness: 1 }),
    pave: new T.MeshStandardMaterial({ ...V, map: texPave, roughness: 0.86 }),
    lot: new T.MeshStandardMaterial({ ...V, map: texSoil, roughness: 0.95 }),
    grass: new T.MeshStandardMaterial({ ...V, map: texGrass, roughness: 1 }),
    field: new T.MeshStandardMaterial({ ...V, map: texField, roughness: 1 }),
    water: new T.MeshStandardMaterial({ map: texWater, roughness: 0.12, metalness: 0.35, envMapIntensity: 1.6 }),
    paint: new T.MeshStandardMaterial({ ...V, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    rail: new T.MeshStandardMaterial({ color: col('#b9bec3'), roughness: 0.28, metalness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    sign: signMat, vsign: vSignMat, leaf: leafMat,
    pool: new T.MeshBasicMaterial({ map: radialTex('rgba(255,214,150,.55)', 'rgba(255,200,120,0)'), transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    blob: new T.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,.6)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  }, FAC);
  const NO_CAST = new Set(['asphalt', 'bed', 'ballast', 'pave', 'lot', 'grass', 'field', 'water', 'paint', 'rail', 'pool', 'blob', 'glassPane', 'lamp']);

  // 同じ素材の部品を1メッシュへまとめる（区画ごとの描画回数を十数回に抑える）
  const _c = {}, C = hex => _c[hex] || (_c[hex] = col(hex));
  const _v = new T.Vector3(), _n = new T.Vector3(), _m3 = new T.Matrix3();
  const BOX_F = [[[1, 0, 0], [0, 0, -1]], [[-1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0]], [[0, 0, -1], [-1, 0, 0]], [[0, 1, 0], [1, 0, 0]], [[0, -1, 0], [1, 0, 0]]];
  class Batch {
    constructor() { this.g = {}; }
    buf(m) { return this.g[m] || (this.g[m] = { p: [], n: [], u: [], c: [], i: [], k: 0 }); }
    vert(b, M, x, y, z, u, v, c) { _v.set(x, y, z); if (M) _v.applyMatrix4(M); if (this.lift) _v.y += this.lift(_v.x, _v.z); b.p.push(_v.x, _v.y, _v.z); b.u.push(u, v); b.c.push(c.r, c.g, c.b); return b.k++; }
    // 4頂点は表から見て反時計回り
    quad(m, M, pts, hex = '#ffffff', uv = [[0, 0], [1, 0], [1, 1], [0, 1]], up) {
      const b = this.buf(m), c = C(hex), k = b.k;
      pts.forEach((p, i) => this.vert(b, M, p[0], p[1], p[2], uv[i][0], uv[i][1], c));
      if (up) _n.set(0, 1, 0);
      else { const a = pts[0], q = pts[1], r = pts[2]; _n.set(q[0] - a[0], q[1] - a[1], q[2] - a[2]).cross(new T.Vector3(r[0] - a[0], r[1] - a[1], r[2] - a[2])).normalize(); if (M) _n.applyMatrix3(_m3.setFromMatrix4(M)).normalize(); }
      for (let i = 0; i < 4; i++) b.n.push(_n.x, _n.y, _n.z);
      b.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    // 水平面：中心(x,z) 幅w(x方向)×奥行d(z方向)
    flat(m, M, x, y, z, w, d, hex, uvs = 0.12, uv) {
      const a = w / 2, e = d / 2;
      this.quad(m, M, [[x - a, y, z + e], [x + a, y, z + e], [x + a, y, z - e], [x - a, y, z - e]], hex,
        uv || [[(x - a) * uvs, (z + e) * uvs], [(x + a) * uvs, (z + e) * uvs], [(x + a) * uvs, (z - e) * uvs], [(x - a) * uvs, (z - e) * uvs]], true);
    }
    // 直方体。uvs>0なら側面UVをメートル基準に、topで屋上素材を変更
    box(m, M, x, y, z, w, h, d, hex = '#ffffff', o = {}) {
      const s = o.uvs || 0, H = [w / 2, h / 2, d / 2], P = [x, y, z];
      BOX_F.forEach(([n, u], f) => {
        if (f === 5 && y - h / 2 < 0.35 && !o.all) return;
        const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
        const L = a => Math.abs(a[0]) * H[0] + Math.abs(a[1]) * H[1] + Math.abs(a[2]) * H[2];
        const lu = L(u), lv = L(v), ln = L(n);
        const pt = (a, b) => [0, 1, 2].map(i => P[i] + n[i] * ln + u[i] * lu * a + v[i] * lv * b);
        const top = f > 3, mat = top && s ? 'plain' : m;
        // 側面は窓が切れないようスパン数を整数に丸める
        const ru = s ? Math.max(0.25, Math.round(lu * 2 * s * 4) / 4) : 1, rv = o.floors ? Math.max(1, Math.round(h / 2.9)) / 4 : s ? h * s : 1;
        const uv = o.cell ? o.cell : s && !top ? [[0, 0], [ru, 0], [ru, rv], [0, rv]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
        this.quad(mat, M, [pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1)], top && s ? (o.top || '#a5a49f') : hex, uv);
      });
    }
    geo(m, M, geometry, hex = '#ffffff') {
      const b = this.buf(m), c = C(hex), k = b.k, P = geometry.attributes.position, N = geometry.attributes.normal, U = geometry.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        this.vert(b, M, P.getX(i), P.getY(i), P.getZ(i), U ? U.getX(i) : 0, U ? U.getY(i) : 0, c);
        _n.set(N.getX(i), N.getY(i), N.getZ(i)).applyMatrix3(_m3.setFromMatrix4(M)).normalize(); b.n.push(_n.x, _n.y, _n.z);
      }
      if (geometry.index) for (let i = 0; i < geometry.index.count; i++) b.i.push(k + geometry.index.getX(i)); else for (let i = 0; i < P.count; i++) b.i.push(k + i);
    }
    cyl(m, M, x, y, z, r0, r1, h, hex, seg = 7, rot) {
      const L = new T.Matrix4().makeTranslation(x, y, z); if (rot) L.multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)));
      if (M) L.premultiply(M);
      const key = [r0, r1, h, seg].join(); this.geo(m, L, Batch.cy[key] || (Batch.cy[key] = new T.CylinderGeometry(r0, r1, h, seg)), hex);
    }
    // 線路に沿う帯
    ribbon(m, s0, s1, l0, l1, y, hex = '#ffffff', o = {}) {
      const b = this.buf(m), c = C(hex); let s = s0, prev = -1; const y1 = o.y1 ?? y, sc = o.v || 0.12;
      for (;;) {
        const p = sampleRoute(s), base = l => o.ground ? terrainY(s) : surfY(s, l);
        const e = [[l0, y], [l1, y1]].map(([l, yy], i) => this.vert(b, null, p.x + p.nx * l, base(l) + yy, p.z + p.nz * l, o.world ? (p.x + p.nx * l) * sc : o.u ? o.u[i] : l * sc, o.world ? (p.z + p.nz * l) * sc : s * sc, c));
        if (y1 !== y && Math.abs(l1 - l0) < 0.3) { const q = (y1 > y ? -1 : 1); _n.set(p.nx * q, 0, p.nz * q); if (o.flip) _n.negate(); } else _n.set(0, o.under ? -1 : 1, 0);
        b.n.push(_n.x, _n.y, _n.z, _n.x, _n.y, _n.z);
        if (prev >= 0) { const [a, d] = [prev, e[0]]; if (o.flip) b.i.push(a, d + 1, a + 1, a, d, d + 1); else b.i.push(a, a + 1, d + 1, a, d + 1, d); }
        prev = e[0];
        if (s >= s1) break;
        const cur = Math.abs(sampleRoute(s + 3).heading - sampleRoute(s).heading) / 3, sl = Math.abs(railY(s + 5) - railY(s)) > 0.004;
        s = Math.min(s1, s + (cur > 0.01 ? 1 : cur > 0.0008 || sl ? 5 : 12.5));
      }
    }
    // GLB の部品を置く。同じ形はまとめて1回で描く
    inst(kind, M, hex) { const L = this.I || (this.I = {}), m = M.clone(), e = m.elements; if (this.lift) e[13] += this.lift(e[12], e[14]); (L[kind] || (L[kind] = [])).push([m, hex]); }
    build(parent, shadow = true) {
      for (const k in this.I) buildInst(parent, k, this.I[k]);
      for (const k in this.g) {
        const b = this.g[k], g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(b.u, 2));
        if (MAT[k].vertexColors) g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
        g.setIndex(b.i);
        const m = new T.Mesh(g, MAT[k]); m.castShadow = shadow && !NO_CAST.has(k); m.receiveShadow = k !== 'pool' && k !== 'blob' && k !== 'glassPane';
        if (k === 'leaf') m.customDepthMaterial = leafDepth;
        if (k === 'pool' || k === 'blob') m.renderOrder = 2;
        m.matrixAutoUpdate = false; parent.add(m);
      }
    }
  }
  Batch.cy = {};
  const sphereG = new T.SphereGeometry(1, 9, 7);
  function addMesh(geo, mat, x = 0, y = 0, z = 0, parent = scene, shadow = true) {
    const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = shadow; parent.add(m); return m;
  }

  // =========================================================================
  // 5. HU300形をモチーフにした3車体連接車（全長29.5m・幅2.65m の実寸）
  // =========================================================================
  const W = 2.65, HW = W / 2;
  const glassMat = new T.MeshStandardMaterial({ color: col('#22303a'), metalness: 0.3, roughness: 0.05, transparent: true, opacity: 0.42, envMapIntensity: 1.7, depthWrite: false });
  const headLedMat = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff5e0, emissiveIntensity: 4.5 });
  const tailLedMat = new T.MeshStandardMaterial({ color: col('#aa0606'), emissive: 0xff1a10, emissiveIntensity: 2.4 });
  const cabinLightMat = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d4, emissiveIntensity: 1.3 });
  const mkPaint = hex => new T.MeshPhysicalMaterial({ color: col(hex), vertexColors: true, metalness: 0, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.06, envMapIntensity: 0.4 });
  const germanPaintMat = mkPaint('#f8b800'), oppPaintMat = mkPaint('#f8b800');
  MAT.paintHero = germanPaintMat; MAT.paintOpp = oppPaintMat;
  MAT.gloss = new T.MeshPhysicalMaterial({ ...V, metalness: 0, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.05, envMapIntensity: 0.5 });
  MAT.tglass = glassMat; MAT.clight = cabinLightMat; MAT.head = headLedMat; MAT.tail = tailLedMat; NO_CAST.add('tglass').add('clight').add('head').add('tail');
  const allSpots = [], allCones = [];

  // 行先表示：文字を描いたあと格子の溝を重ね、LED の粒に見せる
  function ledTex(txt) {
    const [c, x] = makeCanvas(1024, 160); x.fillStyle = '#050505'; x.fillRect(0, 0, 1024, 160);
    x.fillStyle = '#ffa62a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${Math.min(104, 960 / txt.length)}px ${JP}`; x.fillText(txt, 512, 86);
    x.fillStyle = 'rgba(3,3,3,.55)'; for (let i = 0; i < 1024; i += 6) x.fillRect(i, 0, 1.6, 160); for (let i = 0; i < 160; i += 6) x.fillRect(0, i, 1024, 1.6);
    return new T.MeshBasicMaterial({ map: toTex(c, false) });
  }
  const destMats = { 1: ledTex('芳賀・高根沢工業団地'), '-1': ledTex('宇都宮駅東口') };

  // ---- GLB モデルの受け取りと、同じ形をまとめて描く仕組み --------------------------
  const GLB = await BOOT.models;
  await BOOT.step(0.46, 'モデルを配置中');
  const TRAIN3 = !!(GLB.car_end && GLB.car_mid && GLB.bellows), SHELTER3 = !!GLB.station_shelter, POLE3 = !!GLB.catenary_pole, SIGNAL3 = !!GLB.traffic_signal, TREE3 = !!GLB.street_tree, CAR3 = !!GLB.traffic_cars, FOLK3 = !!GLB.passenger;
  // 葉：裏面でも法線を返さない（樹冠の球から写した法線をそのまま使い、裏の板が黒くならないようにする）
  const softLeaf = m => { m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', T.ShaderChunk.normal_fragment_begin.replace('normal = normal * faceDirection;', '')); }; m.customProgramCacheKey = () => 'leaf'; return m; };
  softLeaf(leafMat);
  MAT.carpaint = new T.MeshPhysicalMaterial({ ...V, metalness: 0.08, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.6 });
  // インスタンス描画用の素材。明るさなどは setEnv のあと syncInst で元の素材から写す
  const IM = {}; for (const k of ['plain', 'metal', 'gloss', 'lamp', 'glassPane', 'leaf', 'head', 'tail', 'blob']) IM[k] = MAT[k].clone();
  softLeaf(IM.leaf); IM.wood = softLeaf(MAT.leaf.clone()); IM.carpaint = MAT.carpaint; const iLeafDepth = leafDepth.clone();
  IM.off = new T.MeshStandardMaterial({ color: col('#d9dee2'), roughness: 0.15, metalness: 0.1 }); IM.offRed = new T.MeshStandardMaterial({ color: col('#8d1414'), roughness: 0.25 });
  function syncInst() { for (const k of ['plain', 'metal', 'gloss', 'lamp', 'glassPane', 'leaf', 'head', 'tail']) { const a = MAT[k], b = IM[k]; b.roughness = a.roughness; b.envMapIntensity = a.envMapIntensity; b.emissiveIntensity = a.emissiveIntensity; } IM.wood.envMapIntensity = MAT.leaf.envMapIntensity; IM.head.emissiveIntensity = Math.min(3.2, MAT.head.emissiveIntensity); }
  // 停留場の路線図と券売機の画面
  const infoMat = (() => {
    const [c, x] = makeCanvas(1024, 584); x.fillStyle = '#f7f7f3'; x.fillRect(0, 0, 1024, 584); x.fillStyle = '#17181b'; x.fillRect(0, 0, 1024, 84); x.fillStyle = '#f7c600'; x.fillRect(0, 84, 1024, 8);
    x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.font = `800 40px ${JP}`; x.fillText('宇都宮芳賀ライトレール線 路線図', 34, 44); x.strokeStyle = '#f2b900'; x.lineWidth = 14; x.beginPath(); x.moveTo(50, 190); x.lineTo(974, 190); x.stroke();
    STATIONS.forEach((s, i) => { const X = 50 + i * 924 / 18; x.fillStyle = '#17181b'; x.beginPath(); x.arc(X, 190, 13, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(X, 190, 7, 0, 7); x.fill(); x.fillStyle = '#17181b'; x.textAlign = 'center'; x.font = `800 19px ${JP}`; x.fillText(s.code, X, 156); x.font = `600 ${Math.min(21, 230 / s.name.length)}px ${JP}`; [...s.name].forEach((k, j) => x.fillText(k === 'ー' ? '｜' : k, X, 226 + j * Math.min(22, 236 / s.name.length))); });
    x.textAlign = 'left'; x.font = `600 22px ${JP}`; x.fillStyle = '#3a4048'; x.fillText('全線 14.6km　19停留場　所要 約44分', 34, 548);
    const t = toTex(c, false); return new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.3 });
  })();
  const kioskMat = (() => { const [c, x] = makeCanvas(256, 180), g = x.createLinearGradient(0, 0, 0, 180); g.addColorStop(0, '#0f5aa0'); g.addColorStop(1, '#083a6c'); x.fillStyle = g; x.fillRect(0, 0, 256, 180); x.fillStyle = '#fff'; x.font = `800 22px ${JP}`; x.fillText('きっぷ・チャージ', 16, 32); ['150円', '200円', '250円', '300円', '350円', '400円'].forEach((v, i) => { x.fillStyle = '#eaf2f8'; x.fillRect(16 + (i % 3) * 77, 52 + (i / 3 | 0) * 60, 70, 50); x.fillStyle = '#0b3c6e'; x.font = `800 21px ${JP}`; x.fillText(v, 22 + (i % 3) * 77, 84 + (i / 3 | 0) * 60); }); return new T.MeshBasicMaterial({ map: toTex(c, false) }); })();
  const GNAME = { LRT_Plain: 'plain', LRT_Metal: 'metal', LRT_Gloss: 'gloss', LRT_Lamp: 'lamp', LRT_Pane: 'glassPane', LRT_Leaf: 'leaf', LRT_Head: 'head', LRT_Tail: 'tail', LRT_CarPaint: 'carpaint' };
  const NOCAST3 = new Set(['LRT_Pane', 'LRT_Glass', 'LRT_Lamp', 'LRT_Light', 'LRT_Head', 'LRT_Tail', 'LRT_Info', 'LRT_Meter', 'LRT_Dest']);
  const KIND = {}; // 部品名 → [{形状, 素材, 色を個別に付けるか}]
  const regKind = (name, node, over = {}) => { if (node) KIND[name] = node.prims.map(p => ({ g: p.g, m: over[p.m] || IM[GNAME[p.m]] || IM.plain, cast: !NOCAST3.has(p.m), tint: p.m === 'LRT_CarPaint' || p.m === 'LRT_Leaf', leaf: p.m === 'LRT_Leaf' })); };
  for (const f of ['catenary_pole', 'traffic_signal', 'passenger']) for (const k in GLB[f]) regKind(k, GLB[f][k]);
  if (SHELTER3) {
    for (const p of GLB.station_shelter.Kiosk.prims) if (p.m === 'LRT_Meter') { const u = p.g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, (u.getX(i) - 0.36) / 0.28, (u.getY(i) - 0.1) / 0.8); }
    for (const k of ['Shelter', 'Kiosk']) regKind(k, GLB.station_shelter[k], { LRT_Info: infoMat, LRT_Meter: kioskMat });
  }
  if (TREE3) for (const k of ['A', 'B']) { regKind('Tree_' + k, GLB.street_tree['Tree_' + k]); regKind('TreeLow_' + k, GLB.street_tree['TreeLow_' + k]); regKind('Wood_' + k, GLB.street_tree['TreeLow_' + k], { LRT_Leaf: IM.wood }); }
  if (CAR3) for (const k in GLB.traffic_cars) { const o = { LRT_Head: IM.off, LRT_Tail: IM.offRed }; regKind(k, GLB.traffic_cars[k]); regKind(k === 'Wheel' ? 'ParkWheel' : k.replace('Car_', 'Park_'), GLB.traffic_cars[k], o); }
  // r128 の視錐台判定は元の形状の球しか見ないので、並べた全体を包む球 wSphere を優先させる
  { const f = T.Frustum.prototype.intersectsObject; T.Frustum.prototype.intersectsObject = function (o) { return o.wSphere ? this.intersectsSphere(o.wSphere) : f.call(this, o); }; }
  const FINE = /^(Person_|ParkWheel|Kiosk)/; // 遠くでは見えない小物
  function instMesh(p, n) { const q = new T.InstancedMesh(p.g, p.m, n); q.castShadow = p.cast; q.receiveShadow = p.m !== IM.glassPane; q.matrixAutoUpdate = false; if (p.leaf) q.customDepthMaterial = iLeafDepth; return q; }
  function buildInst(parent, kind, L) {
    const P = KIND[kind], box = new T.Box3(), v = new T.Vector3(); let R = 0;
    P.forEach(p => { R = Math.max(R, p.g.boundingSphere.center.length() + p.g.boundingSphere.radius); }); L.forEach(([m]) => { box.expandByPoint(v.setFromMatrixPosition(m)); }); R *= Math.max(...L.map(([m]) => m.getMaxScaleOnAxis()));
    const S = box.getBoundingSphere(new T.Sphere()); S.radius += R;
    for (const p of P) { const q = instMesh(p, L.length); L.forEach(([m, c], i) => { q.setMatrixAt(i, m); if (p.tint) q.setColorAt(i, C(c || '#ffffff')); }); q.wSphere = S; parent.add(q); const D = parent.userData.lod; if (D) { if (kind.startsWith('Tree_')) { D.hi.push(q); q.visible = false; } else if (kind.startsWith('TreeLow_')) D.lo.push(q); else if (FINE.test(kind)) D.fine.push(q); } }
  }
  // 走る車：位置だけを持つ Object3D を各所の交通処理に渡し、毎フレームまとめて描く
  const BUSD = { ax: [3.1, -2.9], r: 0.48, z: 1.14, w: 0.28, bl: 11.6, bw: 3.7 };
  const FLEET = CAR3 ? (() => {
    const H = [], sets = {}, W = new T.Matrix4(), X = new T.Matrix4(), Y = new T.Matrix4(), sc = new T.Vector3(); let wheels, blobs;
    const vis = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    return {
      add(kind, hex, parent) { const o = new T.Object3D(); parent.add(o); const D = CARS[kind.slice(4)]; H.push({ o, kind, c: C(hex), D: D ? { ax: [D.wb, -D.wb], r: D.r, z: D.W - 0.1, w: 0.2, bl: D.L * 2.35, bw: D.W * 2.9 } : BUSD, a: 0, x: 0, z: 0 }); return o; },
      seal() {
        const mk = (k, n) => KIND[k].map(p => { const q = instMesh(p, n); q.frustumCulled = false; if (p.tint) q.setColorAt(0, C('#ffffff')); q.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(q); return q; });
        const n = {}; H.forEach(h => { n[h.kind] = (n[h.kind] || 0) + 1; }); for (const k in n) sets[k] = { M: mk(k, n[k]), n: 0 };
        wheels = mk('Wheel', H.length * 4); blobs = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), IM.blob, H.length); blobs.frustumCulled = false; blobs.renderOrder = 2; scene.add(blobs);
      },
      sync() {
        let nw = 0, nb = 0; for (const k in sets) sets[k].n = 0;
        H.forEach(h => {
          const o = h.o; if (!vis(o)) return; o.updateWorldMatrix(true, false); const m = o.matrixWorld, e = m.elements, D = h.D;
          const far2 = (e[12] - camera.position.x) ** 2 + (e[14] - camera.position.z) ** 2; if (far2 > 520 * 520) return;
          const d = Math.hypot(e[12] - h.x, e[14] - h.z); if (d < 4) h.a -= d / D.r; h.x = e[12]; h.z = e[14];
          const S = sets[h.kind], i = S.n++; S.M.forEach(q => { q.setMatrixAt(i, m); if (q.instanceColor) q.setColorAt(i, h.c); });
          if (far2 < 170 * 170) for (const x of D.ax) for (const s of [1, -1]) { X.makeRotationZ(h.a).setPosition(x, D.r, s * D.z); if (s < 0) X.multiply(Y.makeRotationY(Math.PI)); X.scale(sc.set(D.r, D.r, D.w)); W.multiplyMatrices(m, X); wheels.forEach(q => q.setMatrixAt(nw, W)); nw++; }
          X.makeTranslation(0, 0.02, 0).scale(sc.set(D.bl, 1, D.bw)); blobs.setMatrixAt(nb++, W.multiplyMatrices(m, X));
        });
        const put = (q, n) => { q.count = n; q.visible = n > 0; if (n) { q.instanceMatrix.needsUpdate = true; if (q.instanceColor) q.instanceColor.needsUpdate = true; } };
        for (const k in sets) sets[k].M.forEach(q => put(q, sets[k].n)); wheels.forEach(q => put(q, nw)); put(blobs, nb);
      }
    };
  })() : null;

  // 運転台の計器：3画面を1枚の横長キャンバスに描く（左=車両状態 中=速度 右=信号・次駅）
  const meterCv = makeCanvas(1536, 192), meterMat = new T.MeshBasicMaterial({ map: toTex(meterCv[0], false) });
  const headOff = std('#dfe4e8', 0.1, 0.12), tailOff = std('#7d1010', 0.1, 0.2); let mascon = null;
  // 電車だけの素材：黒いガラス帯は両面、車内は天井灯で明るむ
  const cabinU = { value: 0.3 }, inside = m => { m.onBeforeCompile = sh => {
    sh.uniforms.uCabin = cabinU; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vIn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvIn = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vIn; uniform float uCabin;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += (min(diffuseColor.rgb, vec3(0.30)) + 0.012) * vec3(1.0, 0.96, 0.9) * uCabin * step(abs(vIn.z), 1.245) * step(0.40, vIn.y) * step(vIn.y, 3.3) * step(vIn.x, 4.12);');
  }; m.customProgramCacheKey = () => 'cabin'; return m; };
  const TM = { plain: inside(MAT.plain.clone()), metal: inside(MAT.metal.clone()), gloss: MAT.gloss.clone() }; TM.gloss.side = T.DoubleSide;
  function syncTrain(mode) { for (const k in TM) { TM[k].roughness = MAT[k].roughness; TM[k].envMapIntensity = MAT[k].envMapIntensity; } cabinU.value = { day: 0.35, rain: 0.75, sunset: 0.6, night: 0.55 }[mode]; }
  function fillTram(G, paintKey, isHero) {
    const dest = destMats[1].clone(), base = { LRT_Paint: MAT[paintKey], LRT_Gloss: TM.gloss, LRT_Plain: TM.plain, LRT_Metal: TM.metal, LRT_Glass: glassMat, LRT_Light: cabinLightMat, LRT_Lamp: MAT.lamp, LRT_Dest: dest, LRT_Meter: meterMat };
    const add = (node, par, mats) => { const g = new T.Group(); g.position.fromArray(node.pos); node.prims.forEach(p => { const m = new T.Mesh(p.g, mats[p.m] || MAT.plain); m.castShadow = !NOCAST3.has(p.m); m.receiveShadow = p.m !== 'LRT_Glass'; g.add(m); }); par.add(g); return g; };
    const fill = (nodes, par, mats, flip) => { for (const k in nodes) {
      if (k === 'MasconLever') { const l = add(nodes[k], par, mats); if (isHero && !flip) mascon = l; continue; }
      if (k.startsWith('Axle')) { let p = par; if (flip) { p = new T.Group(); p.rotation.y = Math.PI; par.add(p); } const w = add(nodes[k], p, mats); if (flip) w.position.x *= -1; G.wheels.push(w); continue; }
      const m = add(nodes[k], par, mats), q = /^Door_([LR])\d_([AB])$/.exec(k); if (!q) continue;
      const side = q[1] === 'R' ? 1 : -1, h = q[2] === 'B' ? 1 : -1, [x, , z] = nodes[k].pos; G.doors.push({ mesh: m, cx: x, ox: x + h * 0.62, cz: z, oz: z + side * 0.09, k: side });
    } };
    const shade = (par, L) => { const b = new Batch(); b.flat('blob', null, 0, 0.05, 0, L, 4.2, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); b.build(par); };
    for (const [grp, dir] of [[G.carA, 1], [G.carB, -1]]) {
      const inn = new T.Group(); if (dir < 0) inn.rotation.y = Math.PI; grp.add(inn);
      fill(GLB.car_end, inn, Object.assign({}, base, dir > 0 ? { LRT_Head: headLedMat, LRT_Tail: tailOff } : { LRT_Head: headOff, LRT_Tail: tailLedMat }), dir < 0); shade(inn, 11.5); if (isHero && dir > 0) headBeams(inn);
    }
    fill(GLB.car_mid, G.carC, base, false); shade(G.carC, 11);
    // 幌：両側の車体の端面に合わせて頂点を混ぜ、急カーブでも隙間を作らない
    const src = GLB.bellows.Bellows.prims[0].g, P0 = src.attributes.position.array, N0 = src.attributes.normal.array, n = P0.length / 3;
    const bl = G.bels.map(g => { const h = src.clone(), m = new T.Mesh(h, MAT.plain); h.attributes.position.setUsage(T.DynamicDrawUsage); h.attributes.normal.setUsage(T.DynamicDrawUsage); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; g.add(m); return h; });
    const key = [0, 0, 0];
    const bend = () => {
      const { carA, carB, carC } = G, c = carC.position; if (!carC.visible) return; if (key[0] === c.x && key[1] === c.z && key[2] === carC.rotation.y) return; key[0] = c.x; key[1] = c.z; key[2] = carC.rotation.y;
      [carA, carB, carC].forEach(g => g.updateMatrix());
      [[carA, carC], [carC, carB]].forEach(([f, r], i) => {
        G.bels[i].position.copy(c); const F = f.matrix.elements, Q = r.matrix.elements, p = bl[i].attributes.position, q = bl[i].attributes.normal, A = p.array, B = q.array;
        for (let j = 0; j < n * 3; j += 3) { const x = P0[j], y = P0[j + 1], z = P0[j + 2], w = clamp(x / 0.54 + 0.5, 0, 1), v = 1 - w, xf = x - 4.8, xr = x + 4.8, a = N0[j], b = N0[j + 1], d = N0[j + 2];
          for (let k = 0; k < 3; k++) { A[j + k] = w * (F[k] * xf + F[4 + k] * y + F[8 + k] * z + F[12 + k]) + v * (Q[k] * xr + Q[4 + k] * y + Q[8 + k] * z + Q[12 + k]) - (k === 0 ? c.x : k === 1 ? c.y : c.z); B[j + k] = w * (F[k] * a + F[4 + k] * b + F[8 + k] * d) + v * (Q[k] * a + Q[4 + k] * b + Q[8 + k] * d); } }
        p.needsUpdate = q.needsUpdate = true;
      });
    };
    let shown = 0; return { bend, setDest: d => { if (d !== shown) { shown = d; dest.map = destMats[d].map; } } };
  }
  // 先頭形状：水平断面（平面形）を高さ方向に積む。塗り分けの境目は段を二重にしてくっきり出す
  function buildNose(x0, x1) {
    const Y = [], P = [], K = [], I = [], U = [], NA = 72, black = [0.010, 0.011, 0.013], yellow = [1, 1, 1], grey = [0.03, 0.03, 0.034];
    const band = (y0, y1, n, c) => { for (let i = 0; i <= n; i++) Y.push([y0 + (y1 - y0) * i / n, c, i === n]); };
    band(0.22, 0.5, 3, grey); band(0.5, 1.28, 8, yellow); band(1.28, 3.18, 16, black); band(3.18, 3.47, 6, yellow);
    Y.forEach(([y, c]) => {
      const up = clamp((y - 1.0) / 2.2, 0, 1), cap = clamp((y - 3.18) / 0.29, 0, 1), chin = clamp((0.62 - y) / 0.4, 0, 1);
      const inset = 0.42 * (1 - Math.sqrt(1 - cap * cap * 0.98)), D = (x1 - x0) - 1.12 * Math.pow(up, 1.45) - 0.16 * chin * chin - inset * 1.6, H = HW - inset;
      for (let j = 0; j <= NA; j++) {
        const q = j / NA * Math.PI, cs = Math.cos(q), sn = Math.sin(q);
        const u = Math.pow(sn, 0.66), z = Math.sign(cs) * Math.pow(Math.abs(cs), 0.62) * H * (1 - 0.10 * u * u);
        P.push(x0 + D * u, y, z); K.push(...c); U.push(0, 0);
      }
    });
    const M1 = NA + 1;
    for (let i = 0; i < Y.length - 1; i++) { if (Y[i][2]) continue; for (let j = 0; j < NA; j++) { const a = i * M1 + j, b = a + M1; I.push(a, a + 1, b + 1, a, b + 1, b); } }
    // 屋根のふた
    const top = (Y.length - 1) * M1, cen = P.length / 3; P.push(x0, 3.47, 0); K.push(...yellow); U.push(0, 0); for (let j = 0; j < NA; j++) I.push(cen, top + j, top + j + 1);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(K, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2));
    g.setIndex(I); g.computeVertexNormals();
    // 二重にした段の法線をそろえ、面のつながりを滑らかにする
    const n = g.attributes.normal; for (let i = 0; i < Y.length - 1; i++) if (Y[i][2]) for (let j = 0; j <= NA; j++) { const a = i * M1 + j, b = a + M1, v = new T.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
    return g;
  }
  const noseGeo = buildNose(2.0, 5.15); // A車中心からの相対

  const CARX = 9.6;
  function headBeams(inn) {
    for (const k of [-1, 1]) {
      const cg = new T.ConeGeometry(1.6, 13, 24, 6, true); cg.translate(0, -6.5, 0); cg.rotateZ(Math.PI / 2);
      { const q = cg.attributes.position, c = new Float32Array(q.count * 3); for (let i = 0; i < q.count; i++) c.fill(Math.pow(1 - clamp(Math.abs(q.getX(i)) / 13, 0, 1), 1.5), i * 3, i * 3 + 3); cg.setAttribute('color', new T.BufferAttribute(c, 3)); }
      const cn = addMesh(cg, new T.MeshBasicMaterial({ color: 0xfff0d0, vertexColors: true, transparent: true, opacity: 0.05, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), 5.0, 1.0, k * 0.85, inn, false);
      cn.rotation.z = -0.05; allCones.push(cn);
    }
    const sp = new T.SpotLight(0xfff0d4, 0, 60, Math.PI / 5, 0.7, 1.3); sp.position.set(5.2, 1.4, 0);
    const tg = new T.Object3D(); tg.position.set(26, 0, 0); inn.add(tg); sp.target = tg; inn.add(sp); allSpots.push(sp);
  }
  function buildTram(paintKey, isHero) {
    const carA = new T.Group(), carC = new T.Group(), carB = new T.Group(), bels = [new T.Group(), new T.Group()];
    [carA, carC, carB, ...bels].forEach(g => { g.rotation.order = 'YZX'; scene.add(g); });
    const wheels = [], doors = [];
    let bend = null, setDest = () => {};
    if (TRAIN3) ({ bend, setDest } = fillTram({ carA, carC, carB, bels, wheels, doors }, paintKey, isHero)); else {
    const wheelG = new T.CylinderGeometry(0.3, 0.3, 0.1, 18).rotateX(Math.PI / 2), hubG = new T.CylinderGeometry(0.12, 0.12, 0.13, 6).rotateX(Math.PI / 2);
    const wm = std('#9aa0a6', 0.85, 0.35), hm = std('#333', 0.5, 0.5);

    // 側面＋床＋屋根。doorX: 両開きドア中心, 窓はその間を埋める
    function body(grp, x0, x1, doorX) {
      const b = new Batch(), L = x1 - x0, m = (x0 + x1) / 2;
      b.box('plain', null, m, 0.33, 0, L, 0.08, W - 0.12, '#55585c', { all: 1 });
      b.box('plain', null, m, 0.2, 0, L, 0.2, W - 0.5, '#1d1f22', { all: 1 });
      b.box('plain', null, m, 3.2, 0, L, 0.05, W - 0.16, '#f2f2ee', { all: 1 });
      b.box('clight', null, m, 3.16, 0.55, L - 0.4, 0.03, 0.16, '#fff', { all: 1 }); b.box('clight', null, m, 3.16, -0.55, L - 0.4, 0.03, 0.16, '#fff', { all: 1 });
      // 屋根：緩い蒲鉾＋肩
      const roof = [[HW - 0.02, 3.18], [HW - 0.06, 3.3], [HW - 0.2, 3.4], [0.6, 3.46], [-0.6, 3.46], [-HW + 0.2, 3.4], [-HW + 0.06, 3.3], [-HW + 0.02, 3.18]];
      for (let i = 0; i < roof.length - 1; i++) { const [z0, y0] = roof[i], [z1, y1] = roof[i + 1]; b.quad(i === 0 || i === roof.length - 2 ? paintKey : 'plain', null, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]], i === 0 || i === roof.length - 2 ? '#ffffff' : '#6d7175'); }
      for (const k of [-1, 1]) {
        const zf = k * (HW - 0.03), cuts = doorX.map(d => [d - 0.68, d + 0.68]).sort((a, c) => a[0] - c[0]);
        let x = x0; const segs = [];
        for (const [a, c] of cuts) { if (a > x) segs.push([x, a]); x = c; } if (x1 > x) segs.push([x, x1]);
        b.box('gloss', null, m, 3.05, zf, L, 0.3, 0.06, '#0d0e11', { all: 1 });
        for (const [a, c] of segs) {
          const w = c - a, q = (a + c) / 2;
          b.box(paintKey, null, q, 0.88, zf, w, 0.8, 0.06, '#ffffff', { all: 1 });
          b.box('plain', null, q, 0.36, zf - k * 0.02, w, 0.26, 0.05, '#24262a', { all: 1 });
          b.box('gloss', null, q, 1.33, zf, w, 0.1, 0.06, '#0d0e11', { all: 1 });
          const n = Math.max(1, Math.round(w / 1.55));
          for (let i = 0; i <= n; i++) b.box('gloss', null, clamp(a + w * i / n, a + 0.05, c - 0.05), 2.14, zf, 0.1, 1.54, 0.055, '#0d0e11', { all: 1 });
          b.box('tglass', null, q, 2.14, zf, w - 0.05, 1.54, 0.02, '#fff', { all: 1 });
          // ロングシート気味の座席と窓越しの乗客
          if (w > 1.3) {
            b.box('plain', null, q, 0.62, k * 0.92, w - 0.3, 0.46, 0.5, '#2b4a63'); b.box('plain', null, q, 1.05, k * 1.13, w - 0.3, 0.5, 0.08, '#2b4a63');
            for (let i = 0; i < w - 0.8; i += 0.75) if ((i * 7 + q * 3 + k) % 2 > 0.6) { const c1 = ['#34495e', '#7a3b3b', '#d8d2c4', '#3e5b45', '#222831'][Math.abs((i * 13 + q * 5) | 0) % 5]; b.box('plain', null, a + 0.55 + i, 1.12, k * 0.86, 0.38, 0.56, 0.26, c1); b.geo('plain', new T.Matrix4().makeTranslation(a + 0.55 + i, 1.55, k * 0.86).scale(new T.Vector3(0.11, 0.14, 0.12)), sphereG, i % 2 ? '#241d1a' : '#c99b7a'); }
          }
        }
        for (const d of doorX) {
          b.cyl('metal', null, d - 0.75, 1.75, k * 0.7, 0.018, 0.018, 2.8, '#f2c230', 6); b.cyl('metal', null, d + 0.75, 1.75, k * 0.7, 0.018, 0.018, 2.8, '#f2c230', 6);
          for (const h of [-1, 1]) {
            const g = new T.Group(), db = new Batch(), cx = d + h * 0.335;
            db.box(paintKey, null, 0, -0.77, 0, 0.65, 1.1, 0.04, '#ffffff', { all: 1 });
            db.box('gloss', null, 0, 1.14, 0, 0.65, 0.14, 0.04, '#0d0e11', { all: 1 }); db.box('gloss', null, 0, -0.2, 0, 0.65, 0.08, 0.04, '#0d0e11', { all: 1 });
            for (const e of [-0.3, 0.3]) db.box('gloss', null, e, 0.47, 0, 0.06, 1.3, 0.04, '#0d0e11', { all: 1 });
            db.box('tglass', null, 0, 0.47, 0, 0.54, 1.28, 0.012, '#fff', { all: 1 });
            db.build(g); g.position.set(cx, 1.7, zf); grp.add(g);
            doors.push({ mesh: g, cx, ox: cx + h * 0.62, cz: zf, oz: zf + k * 0.09, k });
          }
        }
      }
      return b;
    }
    function bogie(grp, x) {
      for (const wx of [-0.9, 0.9]) for (const wz of [-0.55, 0.55]) { const g = new T.Group(); g.position.set(x + wx, 0.3, wz); addMesh(wheelG, wm, 0, 0, 0, g, false); addMesh(hubG, hm, 0, 0, 0, g, false); grp.add(g); wheels.push(g); }
    }
    for (const [grp, dir] of [[carA, 1], [carB, -1]]) {
      const inn = new T.Group(); if (dir < 0) inn.rotation.y = Math.PI; grp.add(inn);
      const b = body(inn, -4.55, 2.02, [-1.2]);
      b.geo(paintKey, new T.Matrix4(), noseGeo);
      // geo()は単色なので塗り分けを頂点色へ戻す
      { const q = b.g[paintKey], src = noseGeo.attributes.color; q.c.splice(q.c.length - src.count * 3, src.count * 3, ...src.array); }
      b.flat('blob', null, 0.2, 0.05, 0, 11.5, 4.2, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      // 屋上機器
      b.box('plain', null, -1.6, 3.6, 0, 3.4, 0.3, 1.7, '#caced1', { all: 1 }); b.box('plain', null, -1.6, 3.77, 0, 1.2, 0.05, 1.2, '#4b4f53', { all: 1 });
      for (const k of [-1, 1]) { b.box(paintKey, null, -1.3, 3.5, k * 1.12, 6.4, 0.28, 0.05, '#ffffff', { all: 1 }); }
      // ヘッドライト（細長いLED）と下部スカート
      const L = dir > 0 ? 'head' : 'tail';
      for (const k of [-1, 1]) {
        b.box('gloss', new T.Matrix4().makeRotationY(-k * 0.5).setPosition(4.72, 0.98, k * 0.86), 0, 0, 0, 0.1, 0.24, 0.42, '#0d0e11', { all: 1 });
        b.box(L, new T.Matrix4().makeRotationY(-k * 0.5).setPosition(4.77, 0.98, k * 0.87), 0, 0.03, 0, 0.06, 0.08, 0.34, '#fff', { all: 1 });
        b.box('gloss', null, 3.0, 2.25, k * 1.46, 0.12, 0.3, 0.18, '#0d0e11', { all: 1 }); // 後方確認カメラ
      }
      // 運転室：デスク・計器・ワイパー
      b.box('plain', null, 3.5, 1.1, 0, 0.9, 0.62, 2.3, '#24272b', { all: 1 });
      for (const k of [-1, 1]) b.box('plain', new T.Matrix4().makeRotationZ(0.42).setPosition(3.45, 2.3, k * 1.13), 0, 0, 0, 0.12, 2.1, 0.12, '#17191c', { all: 1 });
      b.box('plain', null, 3.1, 3.12, 0, 0.5, 0.12, 2.4, '#17191c', { all: 1 });
      b.box('plain', new T.Matrix4().makeRotationZ(0.5).setPosition(3.12, 1.5, 0), 0, 0, 0, 0.42, 0.06, 1.7, '#33373c', { all: 1 });
      b.box('lamp', new T.Matrix4().makeRotationZ(0.5).setPosition(3.10, 1.55, 0.25), 0, 0, 0, 0.2, 0.02, 0.36, '#fff', { all: 1 });
      b.box('metal', null, 2.98, 1.6, -0.5, 0.06, 0.26, 0.06, '#c5c8cb', { all: 1 }); b.box('plain', null, 2.98, 1.74, -0.5, 0.09, 0.07, 0.2, '#0b0b0b', { all: 1 });
      b.build(inn);
      // 前面窓を縁取る内側ピラー（運転台視点でも見える）
      const dest = new T.Mesh(new T.PlaneGeometry(1.5, 0.23), destMats[dir]); dest.position.set(4.2, 2.98, 0); dest.rotation.set(0, Math.PI / 2, 0); dest.rotation.order = 'YXZ'; dest.rotation.x = -0.42; inn.add(dest);
      bogie(inn, -0.2);
      if (isHero && dir > 0) {
        headBeams(inn);
      }
    }
    { // C車
      const b = body(carC, -4.55, 4.55, [-2.4, 2.4]);
      b.flat('blob', null, 0, 0.05, 0, 11, 4.2, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      for (const x of [-3, 3]) b.box('plain', null, x, 3.6, 0, 2.2, 0.3, 1.7, '#caced1', { all: 1 });
      for (const k of [-1, 1]) b.box(paintKey, null, 0, 3.5, k * 1.12, 9.0, 0.28, 0.05, '#ffffff', { all: 1 });
      // シングルアームパンタグラフ（架線高5.0m）
      b.box('metal', null, 0, 3.62, 0, 1.3, 0.08, 1.1, '#33373b', { all: 1 });
      b.cyl('metal', null, 0.05, 4.05, 0, 0.035, 0.035, 1.25, '#5a5f64', 6, [0, 0, 0.98]); b.cyl('metal', null, 0.05, 4.68, 0, 0.025, 0.025, 1.22, '#5a5f64', 6, [0, 0, -1.02]);
      b.box('metal', null, 0.58, 4.98, 0, 0.26, 0.05, 1.5, '#2c2f33', { all: 1 });
      b.build(carC); bogie(carC, 0);
    }
    bels.forEach(g => { const b = new Batch(); for (let i = -2; i <= 2; i++) b.box('plain', null, i * 0.13, 1.8, 0, 0.09, 3.0, W - 0.16 - (i & 1) * 0.1, i & 1 ? '#17181a' : '#232528', { all: 1 }); b.build(g); });

    }

    // 前後2点の弦で車体の向きを決める（急カーブで車体が折れて見える）
    function put(g, s, half, lat, dir) {
      const a = sampleRoute(s - half, lat), c = sampleRoute(s + half, lat);
      const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
      g.position.set((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2);
      g.rotation.y = Math.atan2(-dz, dx) + (dir > 0 ? 0 : Math.PI); g.rotation.z = Math.atan2(dy, Math.hypot(dx, dz)) * dir;
    }
    function placeAt(s, dir = 1) {
      const lat = dir > 0 ? LANE_LRT_MAIN : LANE_LRT_OPP;
      put(carC, s, 4, lat, dir); put(carA, s + dir * CARX, 4, lat, dir); put(carB, s - dir * CARX, 4, lat, dir);
      if (bend) bend(); else { put(bels[0], s + dir * 4.8, 0.8, lat, dir); put(bels[1], s - dir * 4.8, 0.8, lat, dir); }
      setDest(dir);
      return sampleRoute(s, lat);
    }
    const all = [carA, carC, carB, ...bels];
    return { carA, carC, carB, wheels, doors, placeAt, show: v => all.forEach(g => { g.visible = v; }) };
  }
  await BOOT.step(0.52, '電車を組み立て中');
  const heroTrain = buildTram('paintHero', true);
  const oppTrain = buildTram('paintOpp', false);

  // =========================================================================
  // 5b. 車・人・木・家・畑などの部品（曲面で作り、離れたものは軽い形に替える）
  // =========================================================================
  // 格子状の点から、つながった曲面を作る。cls(i,j) が返す名前ごとに分けて返す（法線は全体で計算）
  function surf(P, cls, wrap) {
    const n = P.length, m = P[0].length, pos = [], idx = {}, all = [], id = (i, j) => i * m + (wrap ? j % m : j);
    P.forEach(row => row.forEach(p => pos.push(...p)));
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < (wrap ? m : m - 1); j++) { const k = cls(i, j), q = [id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i + 1, j)]; all.push(...q); if (k) (idx[k] = idx[k] || []).push(...q); }
    // 外向きかどうかを体積の符号で確かめる
    let v = 0; for (let t = 0; t < all.length; t += 3) { const [a, b, c] = [all[t] * 3, all[t + 1] * 3, all[t + 2] * 3]; v += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]); }
    if (v < 0) for (const L of [all, ...Object.values(idx)]) for (let t = 0; t < L.length; t += 3) [L[t + 1], L[t + 2]] = [L[t + 2], L[t + 1]];
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(all); g.computeVertexNormals();
    const N = g.attributes.normal.array, out = {};
    for (const k in idx) { const map = new Map(), pp = [], nn = [], ii = idx[k].map(a => { if (!map.has(a)) { map.set(a, pp.length / 3); pp.push(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]); nn.push(N[a * 3], N[a * 3 + 1], N[a * 3 + 2]); } return map.get(a); }); const h = new T.BufferGeometry(); h.setAttribute('position', new T.Float32BufferAttribute(pp, 3)); h.setAttribute('normal', new T.Float32BufferAttribute(nn, 3)); h.setIndex(ii); out[k] = h; }
    return out;
  }
  // 角の丸い輪を高さ方向に積む。L=[y, 後端x, 前端x, 半幅, 名前]
  function rings(L, M, ex, name) {
    const row = ([y, a, b, w]) => Array.from({ length: M }, (_, j) => { const t = (j + 0.5) / M * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), f = Math.pow(Math.pow(Math.abs(c), ex) + Math.pow(Math.abs(s), ex), -1 / ex); return [(a + b) / 2 + c * f * (b - a) / 2, y, s * f * w]; });
    const P = L.map(row), f = L[0], e = L[L.length - 1], c = q => Array.from({ length: M }, () => [(q[1] + q[2]) / 2, q[0], 0]);
    return surf([c(f), ...P, c(e)], (i, j) => i === 0 ? L[0][4] : i === L.length ? e[4] : name ? name(L[i - 1][4], (j + 1) / M) : L[i - 1][4], true);
  }
  const lerpKeys = (K, x) => { let i = 0; while (i < K.length - 2 && K[i + 1][0] < x) i++; const t = clamp((x - K[i][0]) / (K[i + 1][0] - K[i][0]), 0, 1), q = t * t * (3 - 2 * t); return K[i][1] + (K[i + 1][1] - K[i][1]) * q; };
  // 車種：L=半長 W=半幅 T=ボンネット〜トランクの高さ C=キャビン[y,後,前,半幅]
  const CARS = {
    sedan: { L: 2.28, W: 0.88, wb: 1.36, r: 0.33, T: [[-2.28, 0.78], [-2.0, 0.98], [-1.2, 1.0], [1.0, 0.96], [1.9, 0.82], [2.28, 0.62]], C: [[0.93, -1.72, 1.12, 0.80], [1.0, -1.62, 0.98, 0.79], [1.33, -0.98, 0.32, 0.66], [1.40, -0.82, 0.12, 0.60], [1.44, -0.62, -0.1, 0.46]] },
    hatch: { L: 2.02, W: 0.85, wb: 1.26, r: 0.32, T: [[-2.02, 0.86], [-1.8, 1.02], [0.85, 0.98], [1.6, 0.86], [2.02, 0.62]], C: [[0.95, -1.88, 1.12, 0.78], [1.03, -1.86, 0.98, 0.77], [1.40, -1.62, 0.36, 0.66], [1.48, -1.5, 0.16, 0.60], [1.52, -1.25, -0.1, 0.46]] },
    suv: { L: 2.25, W: 0.92, wb: 1.36, r: 0.37, T: [[-2.25, 0.95], [-2.0, 1.12], [0.9, 1.1], [1.85, 1.0], [2.25, 0.72]], C: [[1.06, -2.1, 1.12, 0.85], [1.14, -2.06, 1.0, 0.84], [1.54, -1.8, 0.4, 0.73], [1.62, -1.65, 0.2, 0.67], [1.67, -1.4, -0.1, 0.5]] },
    van: { L: 2.35, W: 0.87, wb: 1.42, r: 0.33, T: [[-2.35, 0.98], [-2.15, 1.06], [1.45, 1.05], [2.05, 0.92], [2.35, 0.64]], C: [[1.0, -2.28, 1.72, 0.83], [1.08, -2.27, 1.6, 0.825], [1.66, -2.12, 0.92, 0.75], [1.76, -2.0, 0.72, 0.70], [1.81, -1.75, 0.4, 0.54]] },
    kei: { L: 1.70, W: 0.74, wb: 1.18, r: 0.29, T: [[-1.70, 0.92], [-1.6, 1.0], [0.95, 0.99], [1.45, 0.88], [1.70, 0.6]], C: [[0.95, -1.66, 1.2, 0.70], [1.03, -1.65, 1.1, 0.695], [1.60, -1.54, 0.7, 0.64], [1.70, -1.44, 0.54, 0.59], [1.75, -1.2, 0.26, 0.46]] }
  };
  function carGeo(kind, lod) {
    const D = CARS[kind], n = [26, 13, 7][lod], sec = lod === 2 ? [[0.94, 0], [1, 0.45], [0.9, 1], [0, 1.02]] : lod ? [[0.88, 0], [0.98, 0.14], [1, 0.5], [0.96, 0.86], [0.84, 1], [0, 1.03]] : [[0.86, 0], [0.95, 0.06], [0.985, 0.2], [1, 0.42], [1.0, 0.62], [0.985, 0.8], [0.95, 0.92], [0.88, 0.985], [0.7, 1.01], [0.36, 1.03], [0, 1.035]], P = [];
    for (let i = 0; i <= n; i++) {
      const t = -Math.cos(i / n * Math.PI), x = D.L * Math.sign(t) * Math.pow(Math.abs(t), 0.8), e = Math.abs(x) / D.L, yt = lerpKeys(D.T, x), yb = 0.24 + 0.14 * Math.pow(e, 10), w = D.W * (1 - 0.06 * e * e - 0.17 * Math.pow(e, 12)), h = yt - yb;
      const R = sec.map(([z, y]) => [x - Math.sign(x) * 0.10 * Math.pow(e, 14) * Math.abs(y - 0.45) * 2, yb + h * y * (1 - 0.05 * Math.pow(e, 10)), z * w]);
      P.push([...R, ...R.slice(0, -1).reverse().map(([a, b, c]) => [a, b, -c])]);
    }
    const cx = r => r.map(p => [p[0], 0.5, 0]), body = surf([cx(P[0]), ...P, cx(P[n])], () => 'body').body, M = [44, 24, 12][lod];
    const C = D.C.map((c, i) => [...c, i > 0 && i < 2 ? 'glass' : 'paint']);
    // 窓の柱は車体色で残す
    const cab = rings(C, M, 4.2, (k, t) => { if (k !== 'glass' || lod === 2) return k; const a = Math.abs(t - 0.5) * 2, q = 1 - a; return [0.125, 0.86, 0.44].some(v => Math.abs(q - v) < (lod ? 0.045 : 0.026)) ? 'paint' : 'glass'; });
    return { body, glass: cab.glass, paint: cab.paint, D };
  }
  const carCache = {}, carOf = (k, l) => carCache[k + l] || (carCache[k + l] = carGeo(k, l));
  const tireG = (() => { const p = [[0.6, -0.5], [0.94, -0.5], [1, -0.3], [1, 0.3], [0.94, 0.5], [0.6, 0.5]].map(([x, y]) => new T.Vector2(x, y)); return new T.LatheGeometry(p, 28).rotateX(Math.PI / 2); })();
  const CARK = ['sedan', 'van', 'kei', 'suv', 'hatch', 'kei', 'van'], ID4 = new T.Matrix4();
  const scaleM = (x, y, z, a, b, c) => new T.Matrix4().makeTranslation(x, y, z).scale(new T.Vector3(a, b, c));
  function wheelInto(b, M, x, z, r, lod) {
    const Q = m => M.clone().multiply(m);
    if (lod) { b.cyl('plain', M, x, r, z, r, r, 0.2, '#131416', lod === 2 ? 7 : 12, [Math.PI / 2, 0, 0]); if (lod < 2) b.cyl('metal', M, x, r, z, r * 0.62, r * 0.62, 0.215, '#aeb3b8', 10, [Math.PI / 2, 0, 0]); return; }
    b.geo('plain', Q(scaleM(x, r, z, r, r, 0.2)), tireG, '#141517'); b.cyl('metal', M, x, r, z, r * 0.66, r * 0.66, 0.15, '#5a5e63', 20, [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 5; i++) b.box('metal', M.clone().multiply(new T.Matrix4().makeRotationZ(i * Math.PI * 0.4).setPosition(x, r, z)), r * 0.33, 0, 0, r * 0.62, r * 0.17, 0.185, '#c9cdd1', { all: 1 }); b.cyl('metal', M, x, r, z, r * 0.15, r * 0.15, 0.2, '#d9dcdf', 10, [Math.PI / 2, 0, 0]);
  }
  // 車1台。wheels=false のときは車輪を付けない（走る車は別に回す）
  function carInto(b, M, hex, kind = 'sedan', lod = 1, wheels = true, lamps = true) {
    M = M || ID4;
    if (CAR3 && lod < 2) { // GLB：車体＋車輪4つ
      const D = CARS[kind]; b.inst('Park_' + kind, M, hex); for (const x of [D.wb, -D.wb]) for (const z of [-1, 1]) b.inst('ParkWheel', M.clone().multiply(new T.Matrix4().makeRotationY(z > 0 ? 0 : Math.PI).setPosition(x, D.r, z * (D.W - 0.1)).scale(new T.Vector3(D.r, D.r, 0.2))));
      b.flat('blob', M, 0, 0.02, 0, D.L * 2.35, D.W * 2.9, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); return;
    }
    const G = carOf(kind, lod), D = G.D, { L, W } = D;
    b.geo('gloss', M, G.body, hex); b.geo('gloss', M, G.paint, hex); if (G.glass) b.geo('gloss', M, G.glass, '#0f1418');
    if (wheels) for (const x of [D.wb, -D.wb]) for (const z of [-1, 1]) wheelInto(b, M, x, z * (W - 0.1), D.r, lod);
    b.flat('blob', M, 0, 0.02, 0, L * 2.35, W * 2.9, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    if (lod === 2) return;
    for (const x of [D.wb, -D.wb]) for (const z of [-1, 1]) b.cyl('plain', M, x, D.r + 0.02, z * (W - 0.012), D.r + 0.055, D.r + 0.055, 0.03, '#0b0c0e', lod ? 12 : 26, [Math.PI / 2, 0, 0]);
    const yf = lerpKeys(D.T, L * 0.96), yr = lerpKeys(D.T, -L * 0.96);
    if (lamps) for (const z of [-1, 1]) {
      b.box('head', new T.Matrix4().makeRotationY(-z * 0.42).setPosition(L * 0.955, yf - 0.06, z * W * 0.7).premultiply(M), 0, 0, 0, 0.1, 0.1, 0.34, '#fff', { all: 1 });
      b.box('tail', new T.Matrix4().makeRotationY(z * 0.36).setPosition(-L * 0.965, yr - 0.1, z * W * 0.74).premultiply(M), 0, 0, 0, 0.09, 0.16, 0.26, '#fff', { all: 1 });
    }
    b.box('plain', M, L * 0.985, 0.46, 0, 0.06, 0.14, W * 1.05, '#14161a', { all: 1 }); b.box('plain', M, L * 0.996, 0.47, 0, 0.05, 0.11, 0.33, '#eef0ee', { all: 1 }); b.box('plain', M, -L * 0.996, 0.62, 0, 0.05, 0.13, 0.33, kind === 'kei' ? '#f0cf2e' : '#eef0ee', { all: 1 });
    if (lod) return;
    const yw = D.C[0][0];
    for (const z of [-1, 1]) { // ドアミラー、取っ手、ドアの筋、サイドモール
      b.geo('gloss', M.clone().multiply(scaleM(D.C[0][2] - 0.36, yw + 0.1, z * (W + 0.07), 0.09, 0.08, 0.12)), sphereG, hex);
      for (const x of [-0.72, 0.28]) { b.box('metal', M, x, yw - 0.1, z * (W + 0.004), 0.17, 0.03, 0.03, '#b9bdc1', { all: 1 }); b.box('plain', M, x + 0.62, yw - 0.32, z * (W - 0.003), 0.012, 0.5, 0.02, '#15171a', { all: 1 }); }
      b.box('plain', M, 0, 0.3, z * (W * 0.965), D.wb * 2 - 0.86, 0.09, 0.05, '#17191c', { all: 1 });
    }
    b.box('plain', new T.Matrix4().makeRotationZ(0.5).setPosition(D.C[0][2] - 0.12, yw + 0.07, 0.2).premultiply(M), 0, 0, 0, 0.02, 0.02, 0.6, '#0a0b0c', { all: 1 });
  }
  const busG = [0, 1].map(l => rings([[0.32, -5.2, 5.2, 1.2, 'dark'], [0.42, -5.24, 5.26, 1.23, 'low'], [1.42, -5.25, 5.28, 1.24, 'glass'], [2.62, -5.22, 5.18, 1.22, 'top'], [2.92, -5.18, 5.1, 1.19, 'top'], [3.04, -5.05, 4.95, 1.08, 'top'], [3.08, -4.8, 4.7, 0.9, 'top']], l ? 24 : 56, 14, (k, t) => k !== 'glass' ? k : (t * (l ? 12 : 28)) % (l ? 3 : 4) < 0.5 && Math.abs(Math.abs(t - 0.5) - 0.25) < 0.21 ? 'dark' : 'glass'));
  function busInto(b, M, lod = 0, c = ['#f4f2ec', '#1f7a4a']) {
    M = M || ID4; const G = busG[lod ? 1 : 0]; b.geo('gloss', M, G.low, c[0]); b.geo('gloss', M, G.top, c[0]); b.geo('gloss', M, G.glass, '#0f1418'); b.geo('plain', M, G.dark, '#15181b');
    for (const z of [-1, 1]) { b.box('gloss', M, 0, 0.95, z * 1.235, 9.6, 0.26, 0.03, c[1], { all: 1 }); b.box('head', M, 5.24, 0.78, z * 0.86, 0.08, 0.16, 0.34, '#fff', { all: 1 }); b.box('tail', M, -5.24, 0.95, z * 0.96, 0.06, 0.3, 0.2, '#fff', { all: 1 }); b.box('gloss', M, 5.42, 2.25, z * 1.32, 0.12, 0.42, 0.2, '#111', { all: 1 }); for (const x of [3.1, -2.9]) b.cyl('plain', M, x, 0.5, z * 1.23, 0.57, 0.57, 0.04, '#0b0c0e', 20, [Math.PI / 2, 0, 0]); }
    b.box('lamp', M, 5.2, 2.78, 0, 0.1, 0.24, 1.5, '#fff', { all: 1 }); b.box('plain', M, -0.6, 3.2, 0, 2.6, 0.24, 1.6, '#d9dbd9', { all: 1 });
    b.flat('blob', M, 0, 0.02, 0, 11.6, 3.7, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  const cabG = rings([[0.5, 0, 1.75, 0.98, 'low'], [1.35, 0, 1.78, 1.0, 'glass'], [2.0, 0, 1.52, 0.95, 'low'], [2.18, 0.05, 1.36, 0.88, 'low']], 28, 9), boxG = rings([[0, -0.5, 0.5, 0.5, 'a'], [0.02, -0.505, 0.505, 0.505, 'a'], [0.98, -0.505, 0.505, 0.505, 'a'], [1, -0.5, 0.5, 0.5, 'a']], 28, 24).a;
  // 小型トラック・大型トラック（len=荷台の長さ）
  function truckInto(b, M, hex, len = 3.6, wheels = true) {
    const k = len > 5 ? 1.22 : 1, S = M.clone().scale(new T.Vector3(k, k, k)), X = len / k / 2;
    const C = S.clone().multiply(new T.Matrix4().makeTranslation(X - 0.75, 0, 0)); b.geo('gloss', C, cabG.low, hex); b.geo('gloss', C, cabG.glass, '#0f1418');
    b.geo('gloss', S.clone().multiply(scaleM(-0.9, 0.85, 0, X * 2 + 0.1, 1.95, 2.06)), boxG, '#eceeee'); b.box('plain', S, -0.2, 0.68, 0, X * 2 + 1.4, 0.24, 0.9, '#1c1e21', { all: 1 });
    for (const z of [-1, 1]) { b.box('head', S, X + 1.02, 0.78, z * 0.74, 0.06, 0.16, 0.3, '#fff', { all: 1 }); b.box('tail', S, -X - 0.98, 0.78, z * 0.8, 0.05, 0.14, 0.3, '#fff', { all: 1 }); }
    if (wheels) for (const x of len > 5 ? [X + 0.3, -X + 0.5, -X - 0.3] : [X + 0.25, -X + 0.1]) for (const z of [-1, 1]) wheelInto(b, S, x, z * 0.84, 0.4, 1);
    b.flat('blob', S, 0, 0.02, 0, len / k + 3.6, 3, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }

  // --- 人：丸みのある胴・手足・頭と髪 ---
  const lathe = (P, n = 12) => new T.LatheGeometry(P.map(([r, y]) => new T.Vector2(Math.max(0.0001, r), y)), n);
  const BODY = [16, 8].map(n => ({
    torso: lathe([[0, -0.02], [0.8, 0], [0.98, 0.06], [0.94, 0.25], [0.88, 0.42], [0.97, 0.62], [1, 0.74], [0.95, 0.83], [0.80, 0.905], [0.55, 0.965], [0.33, 1.005], [0.25, 1.05], [0.24, 1.13], [0, 1.14]], n),
    skirt: lathe([[0, 0], [1.3, 0], [1.25, 0.06], [0.9, 0.7], [0.72, 1], [0, 1.02]], n),
    limb: lathe([[0, 0.03], [0.7, 0.02], [1, -0.05], [0.98, -0.3], [0.84, -0.52], [0.86, -0.6], [0.72, -0.92], [0.6, -1], [0, -1.01]], Math.max(6, n - 6)),
    ball: new T.SphereGeometry(1, n, Math.max(6, n - 4)), hair: new T.SphereGeometry(1, n, 9, 0, 6.2832, 0, 1.95)
  }));
  const LOOK = { top: ['#2f4358', '#a33b32', '#e9e5da', '#3f5f4b', '#c89b3c', '#23262c', '#7f8fa6', '#7b5a86', '#d98f6c', '#5b7f95', '#c9ced3', '#6b4a3a'], low: ['#23272f', '#39465a', '#5b5348', '#8a8172', '#1b1c20', '#4d5a48'], hair: ['#17130f', '#1f1814', '#2a1f18', '#4a3222', '#8d8a86'], skin: ['#e0b495', '#d3a585', '#c99772'] };
  const pick = (r, a) => a[r() * a.length | 0];
  function look(r) { const child = r() < 0.13; return { h: child ? 0.68 + r() * 0.12 : 0.93 + r() * 0.13, f: r() < 0.5, skirt: r() < 0.28, top: pick(r, LOOK.top), low: pick(r, LOOK.low), hair: pick(r, LOOK.hair), skin: pick(r, LOOK.skin), bag: r(), hat: r() < 0.12, long: r() < 0.5 }; }
  function trunk(b, M, o, lod) { // 胴と頭（腰より上）
    const G = BODY[lod], Q = m => M.clone().multiply(m), g = (k, geo, c) => b.geo(k, Q(geo[1]), geo[0], c), h = o.h, sk = o.f && o.skirt;
    g('plain', [G.torso, scaleM(0, 0.86 * h, 0, 0.125, 0.56 * h, o.f ? 0.172 : 0.2)], o.top);
    if (sk) g('plain', [G.skirt, scaleM(0, 0.48 * h, 0, 0.17, 0.44 * h, 0.2)], o.low); else g('plain', [G.ball, scaleM(0, 0.86 * h, 0, 0.115, 0.1, 0.165)], o.low);
    g('plain', [G.ball, scaleM(0.01, 1.565 * h, 0, 0.098, 0.128, 0.088)], o.skin); g('plain', [G.hair, new T.Matrix4().makeRotationZ(0.6).setPosition(-0.002, 1.582 * h, 0).multiply(scaleM(0, 0, 0, 0.115, 0.124, 0.103))], o.hair);
    if (o.f && o.long) g('plain', [G.ball, scaleM(-0.075, 1.47 * h, 0, 0.05, 0.16, 0.085)], o.hair);
    if (lod) return;
    g('plain', [G.ball, scaleM(0.105, 1.555 * h, 0, 0.018, 0.02, 0.014)], o.skin); for (const z of [-1, 1]) { g('plain', [G.ball, scaleM(0.096, 1.585 * h, z * 0.034, 0.008, 0.01, 0.012)], '#1b1512'); g('plain', [G.ball, scaleM(0, 1.56 * h, z * 0.09, 0.02, 0.03, 0.012)], o.skin); }
    if (o.hat) { b.cyl('plain', M, 0, 1.66 * h, 0, 0.09, 0.115, 0.1, o.low, 16); b.cyl('plain', M, 0.04, 1.62 * h, 0, 0.17, 0.17, 0.015, o.low, 16); }
    if (o.bag < 0.3) { const P = G.torso; b.geo('plain', Q(scaleM(-0.17, 0.95 * h, 0, 0.09, 0.42 * h, 0.15)), P, o.h < 0.85 ? '#a3242b' : '#26282e'); } else if (o.bag < 0.5) { b.box('plain', M, 0.02, 0.72 * h, 0.29, 0.26, 0.22, 0.09, '#6b4a30', { all: 1 }); }
  }
  function limbInto(b, M, x, y, z, r, len, tilt, hex, lod, spread = 0) { b.geo('plain', new T.Matrix4().makeRotationFromEuler(new T.Euler(spread, 0, tilt)).setPosition(x, y, z).multiply(scaleM(0, 0, 0, r, len, r)).premultiply(M), BODY[lod].limb, hex); }
  // 立っている人（区画にまとめて描く）
  function person(b, M, x, z, r, lod = 1) {
    const o = look(r), Q = M.clone().multiply(new T.Matrix4().makeTranslation(x, 0, z)), h = o.h, st = (r() - 0.5) * 0.16, bare = o.f && o.skirt;
    if (FOLK3) { // GLB の8人から選ぶ。子どもは少なめ
      const k = h < 0.85 ? 7 : Math.min(6, r() * 7 | 0), q = 0.965 + r() * 0.07; b.inst('Person_' + k, Q.clone().scale(new T.Vector3(q, q, q)));
      b.flat('blob', Q, 0, 0.015, 0, 0.95, 0.95, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); return;
    }
    trunk(b, Q, o, lod); for (const k of [-1, 1]) { limbInto(b, Q, 0, 0.86 * h, k * 0.085, bare ? 0.058 : 0.078, 0.82 * h, k * st, bare ? o.skin : o.low, lod); b.geo('plain', Q.clone().multiply(scaleM(0.045 + Math.sin(k * st) * 0.8 * h, 0.045, k * 0.085, 0.13, 0.05, 0.05)), BODY[lod].ball, '#191a1d'); limbInto(b, Q, 0, 1.36 * h, k * (o.f ? 0.165 : 0.192), 0.052, 0.6 * h, r() < 0.2 ? 0.9 : -k * st * 0.8, o.top, lod, -k * 0.08); }
    b.flat('blob', Q, 0, 0.015, 0, 0.95, 0.95, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  // 歩く人：股・膝・肩・肘が曲がる
  function walker(i) {
    const r = rng(i + 500), o = look(r), g = new T.Group(), b = new Batch(), h = o.h, bare = o.f && o.skirt; trunk(b, ID4, o, 0); b.flat('blob', null, 0, 0.02, 0, 1, 1, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); b.build(g);
    const seg = (par, y, z, f) => { const q = new T.Group(), lb = new Batch(); q.position.set(0, y, z); f(lb); lb.build(q); par.add(q); return q; }, leg = z => { const a = seg(g, 0.86 * h, z, l => limbInto(l, ID4, 0, 0, 0, bare ? 0.06 : 0.082, 0.44 * h, 0, bare ? o.skin : o.low, 0)); const k = seg(a, -0.42 * h, 0, l => { limbInto(l, ID4, 0, 0.02, 0, bare ? 0.05 : 0.066, 0.42 * h, 0, bare ? o.skin : o.low, 0); l.geo('plain', scaleM(0.05, -0.4 * h, 0, 0.14, 0.048, 0.052), BODY[0].ball, '#1c1d21'); }); return [a, k]; };
    const arm = z => { const a = seg(g, 1.335 * h, z, l => limbInto(l, ID4, 0, 0, 0, 0.054, 0.3 * h, 0, o.top, 0)); const k = seg(a, -0.28 * h, 0, l => { limbInto(l, ID4, 0, 0.01, 0, 0.044, 0.27 * h, 0, o.top, 0); l.geo('plain', scaleM(0.005, -0.3 * h, 0, 0.034, 0.055, 0.026), BODY[0].ball, o.skin); }); return [a, k]; };
    const [legL, kneeL] = leg(-0.085), [legR, kneeR] = leg(0.085), w = o.f ? 0.168 : 0.197, [armL, elL] = arm(-w), [armR, elR] = arm(w); return { mesh: g, legL, legR, kneeL, kneeR, armL, armR, elL, elR, h };
  }
  function walkPose(p, a) { // a=歩調の位相
    const s = Math.sin(a), c = Math.cos(a); p.legL.rotation.z = s * 0.46; p.legR.rotation.z = -s * 0.46; p.kneeL.rotation.z = -Math.max(0, c) * 0.85 - 0.06; p.kneeR.rotation.z = -Math.max(0, -c) * 0.85 - 0.06;
    p.armL.rotation.z = -s * 0.42; p.armR.rotation.z = s * 0.42; p.elL.rotation.z = 0.28 + Math.max(0, -s) * 0.4; p.elR.rotation.z = 0.28 + Math.max(0, s) * 0.4;
  }

  // --- 木：樹種を増やし、遠い木は葉のかたまりを減らす ---
  function tree(b, M, x, z, h, r, kind, lod = 0) {
    if (!kind) { const q = r(); kind = q < 0.62 ? 'broad' : q < 0.76 ? 'zelkova' : q < 0.86 ? 'ginkgo' : q < 0.93 ? 'conifer' : 'cherry'; }
    const con = kind === 'conifer', cedar = kind === 'cedar', cone = con || cedar || kind === 'ginkgo', tone = pick(r, { broad: ['#ffffff', '#e6f0d8', '#cfdfbe', '#f4f2cf'], zelkova: ['#f0f4d0', '#dfe9b4', '#ffe9b8'], ginkgo: ['#fff3a8', '#f6f2b0', '#e9f0b0'], conifer: ['#a9c3a4', '#9ab79c', '#b9cfae'], cedar: ['#8fa98c', '#84a084', '#9fb497'], cherry: ['#dcebc6', '#cfe3b8', '#f3dcc0'], shrub: ['#d9e8c4', '#c3d8ac', '#f0f0c8'] }[kind]);
    if (TREE3 && !lod && (kind === 'broad' || kind === 'zelkova' || kind === 'cherry')) { // GLB：近くは葉の多い形、遠くと林は軽い形
      for (let i = 0; i < 124; i++) r();
      const v = Math.abs(Math.sin(x * 12.9 + z * 7.3 + h * 3.1) * 977) % 1, q = h / 7, wd = kind === 'zelkova' ? 1.16 : kind === 'cherry' ? 1.1 : 1, ab = v < 0.5 ? 'A' : 'B';
      const Q = M.clone().multiply(new T.Matrix4().makeRotationY(v * 6.283).setPosition(x, 0, z).scale(new T.Vector3(q * wd, q, q * wd)));
      if (b.woods) b.inst('Wood_' + ab, Q, tone); else { b.inst('Tree_' + ab, Q, tone); b.inst('TreeLow_' + ab, Q, tone); }
      b.flat('blob', M, x, 0.03, z, h * 0.7, h * 0.7, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); return;
    }
    const shrub = kind === 'shrub', zel = kind === 'zelkova', y0 = shrub ? 0 : h * (cedar ? 0.26 : con ? 0.12 : 0.34), R = h * (shrub ? 0.6 : cedar ? 0.15 : con ? 0.24 : cone ? 0.22 : zel ? 0.4 : 0.30), n = shrub ? 7 : lod ? 7 : Q.tier === 'low' ? 13 : 24;
    if (!shrub) { b.cyl('plain', M, x, h * (cone ? 0.42 : 0.27), z, h * (cone ? 0.006 : 0.014), h * 0.024, h * (cone ? 0.84 : 0.54), cedar || con ? '#5d4030' : '#5a4a3b', lod ? 4 : 8); if (!lod && !cone) for (let i = 0; i < 4; i++) { const a = i * 1.6 + r(), t = 0.62; b.cyl('plain', M, x + Math.cos(a) * h * 0.075, h * 0.5, z + Math.sin(a) * h * 0.075, h * 0.005, h * 0.010, h * 0.24, '#5a4a3b', 5, [Math.sin(a) * t, 0, -Math.cos(a) * t]); } }
    const lb = b.buf('leaf'), c0 = C(tone); _m3.setFromMatrix4(M); const e = new T.Euler(), q = new T.Vector3();
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) : 0, a = i * 2.4 + r(), rad = cone && !shrub ? R * (1.12 - u) : R * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, u * 0.86 + 0.12))), cy = shrub ? h * (0.3 + 0.35 * u) : y0 + (h - y0 - R * 0.5) * u + R * 0.2;
      const cx = x + Math.cos(a) * rad * 0.62, cz = z + Math.sin(a) * rad * 0.62, sz = (cone && !shrub ? R * (0.72 - 0.36 * u) + h * 0.03 : shrub ? h * 0.5 : h * (0.17 + r() * 0.06)) * (lod ? 1.5 : 1), k = lb.k, sh = 0.5 + 0.5 * u;
      e.set(r() * 1.2 - 0.6, a + r(), r() * 6.28);
      for (const [p, w] of LEAFQ) {
        q.set(p * sz, w * sz, 0).applyEuler(e); b.vert(lb, M, cx + q.x, cy + q.y, cz + q.z, (p + 1) / 2, (w + 1) / 2, { r: c0.r * sh, g: c0.g * sh, b: c0.b * sh });
        _n.set(cx + q.x - x, (cy + q.y - h * 0.6) * 0.9 + h * 0.12, cz + q.z - z).applyMatrix3(_m3).normalize(); lb.n.push(_n.x, _n.y, _n.z);
      }
      lb.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    if (!shrub) b.flat('blob', M, x, 0.03, z, h * 0.7, h * 0.7, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  const LEAFQ = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  // 草むら・花：葉の板を低く並べる
  function tuft(b, M, x, z, w, h, tone, r) {
    const lb = b.buf('leaf'), c = C(tone); for (const a of [r() * 3, r() * 3 + 1.5]) { const k = lb.k, dx = Math.cos(a) * w / 2, dz = Math.sin(a) * w / 2; for (const [p, q] of LEAFQ) { const s = q > 0 ? 2.1 : 1.3; b.vert(lb, M, x + dx * p, q > 0 ? h : -0.08, z + dz * p, (p + 1) / 2, q > 0 ? 0.95 : 0.3, { r: c.r * s, g: c.g * s, b: c.b * s }); lb.n.push(0, 1, 0); } lb.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  }

  // --- 住宅：屋根の形・外壁・外構の組み合わせで変化をつける ---
  const ROOFC = ['#5b5f66', '#6d5146', '#474b52', '#7c6a58', '#3b4148', '#8a4f3c', '#4d5f5c'];
  function solar(b, M, x, y, z, w, d, tilt, k = 1) { const Q = new T.Matrix4().makeRotationX(k * tilt).setPosition(x, y, z).premultiply(M); b.box('gloss', Q, 0, 0.08, 0, w, 0.06, d, '#16233d', { all: 1 }); for (let i = 1; i < Math.round(w / 1.1); i++) b.box('metal', Q, -w / 2 + i * w / Math.round(w / 1.1), 0.115, 0, 0.03, 0.012, d, '#8d98a8', { all: 1 }); }
  function house(b, M, w, h, d, r, side, far) {
    far = far || (Q.tier === 'low' && r() < 0.6);
    const S = side, zf = S * d / 2, st = r(), rc = pick(r, ROOFC), wc = pick(r, ['#ffffff', '#efe2c8', '#dcd3c4', '#c7d2d3', '#e4cdb8', '#f7f3ea', '#cfc3b2', '#b9c0c0']), W = (k, x, y, z, a, c, e, hex, o) => b.box(k, M, x, y, z, a, c, e, hex, o);
    const gable = (cx, cz, a, c, y, t, hex, e = 0.55) => { const X = a / 2 + e, Z = c / 2 + e, dy = t * e / (c / 2), P = [[-X, y - dy, Z], [X, y - dy, Z], [X, y + t, 0], [-X, y + t, 0]], sh = p => p.map(([u, v, q]) => [cx + u, v, cz + q]); b.quad('plain', M, sh(P), hex); b.quad('plain', M, sh([[X, y - dy, -Z], [-X, y - dy, -Z], [-X, y + t, 0], [X, y + t, 0]]), hex); for (const s of [-1, 1]) { const g = [[s * a / 2, y - 0.02, s * c / 2], [s * a / 2, y - 0.02, -s * c / 2], [s * a / 2, y + t, 0], [s * a / 2, y + t, 0]]; b.quad('plain', M, sh(g), wc); b.box('plain', M, cx + s * X, y + t / 2 - dy / 2 - 0.02, cz, 0.05, 0.1, 0.1, hex, { all: 1 }); } b.quad('plain', M, sh([[-X, y - dy - 0.1, -Z], [X, y - dy - 0.1, -Z], [X, y - dy - 0.1, Z], [-X, y - dy - 0.1, Z]]), '#d8d3c8'); };
    const hip = (cx, cz, a, c, y, t, hex, e = 0.6) => { const X = a / 2 + e, Z = c / 2 + e, R = Math.max(0.2, X - Z), q = p => p.map(([u, v, o]) => [cx + u, v, cz + o]); b.quad('plain', M, q([[-X, y, Z], [X, y, Z], [R, y + t, 0], [-R, y + t, 0]]), hex); b.quad('plain', M, q([[X, y, -Z], [-X, y, -Z], [-R, y + t, 0], [R, y + t, 0]]), hex); b.quad('plain', M, q([[X, y, Z], [X, y, -Z], [R, y + t, 0], [R, y + t, 0]]), hex); b.quad('plain', M, q([[-X, y, -Z], [-X, y, Z], [-R, y + t, 0], [-R, y + t, 0]]), hex); b.quad('plain', M, q([[-X, y - 0.06, -Z], [X, y - 0.06, -Z], [X, y - 0.06, Z], [-X, y - 0.06, Z]]), '#d8d3c8'); };
    const U = { uvs: 1 / 13, top: '#9b9a95', floors: 1 };
    if (st < 0.30) { W('house', 0, h / 2, 0, w, h, d, wc, U); gable(0, 0, w, d, h, d * 0.26, rc); if (r() < 0.4) solar(b, M, 0, h + d * 0.13 + 0.03, S * d * 0.25, w * 0.72, d * 0.42, Math.atan(0.52), S); }
    else if (st < 0.52) { W('house', 0, h / 2, 0, w, h, d, wc, U); hip(0, 0, w, d, h, d * 0.28, rc); }
    else if (st < 0.70) { // 箱型のモダン住宅
      const c2 = pick(r, ['#3f444a', '#8b6a4c', '#e9e6de', '#5c6b70']), u = r() < 0.5 ? -1 : 1, H = h + 0.7; W('house', -u * w * 0.14, H / 2, 0, w * 0.72, H, d, wc, U); W('house', u * w * 0.3, h * 0.42, S * d * 0.06, w * 0.42, h * 0.84, d * 0.92, c2, U); W('plain', -u * w * 0.14, H + 0.05, 0, w * 0.74, 0.12, d + 0.12, '#dedfdc', { all: 1 }); W('plain', u * w * 0.3, h * 0.84 + 0.05, S * d * 0.06, w * 0.44, 0.12, d * 0.94, '#d2d3d0', { all: 1 }); if (r() < 0.35) solar(b, M, -u * w * 0.14, H + 0.3, 0, w * 0.6, d * 0.6, 0.17, S);
    } else if (st < 0.84) { // 片流れ屋根
      const t = d * 0.22; W('house', 0, h / 2, 0, w, h, d, wc, U); const X = w / 2 + 0.4, Z = d / 2 + 0.45, A = h, B = h + t; b.quad('plain', M, S > 0 ? [[-X, A, Z], [X, A, Z], [X, B, -Z], [-X, B, -Z]] : [[X, A, -Z], [-X, A, -Z], [-X, B, Z], [X, B, Z]], rc); for (const s of [-1, 1]) b.quad('plain', M, (s * S > 0 ? v => v : v => v.reverse())([[s * w / 2, A - 0.05, S * d / 2], [s * w / 2, A - 0.05, -S * d / 2], [s * w / 2, B - 0.1, -S * d / 2], [s * w / 2, A - 0.05, S * d / 2]]), wc); W('plain', 0, h + t / 2, -S * d / 2, w, t, 0.12, wc, { all: 1 }); if (r() < 0.6) solar(b, M, 0, h + t / 2 + 0.06, 0, w * 0.82, d * 0.8, Math.atan(t / d), S);
    } else { // 瓦屋根の和風住宅（平屋に小さな二階）
      const a = Math.min(3.2, h), k = '#3d4247'; W('house', 0, a / 2, 0, w, a, d, '#efe6d3', U); hip(0, 0, w, d, a, 1.5, k, 0.95); W('house', -w * 0.12, a + 1.6, 0, w * 0.5, 2.6, d * 0.6, '#efe6d3', U); gable(-w * 0.12, 0, w * 0.5, d * 0.6, a + 2.9, 1.2, k, 0.7); W('plain', 0, a * 0.42, zf + S * 0.02, w * 0.6, 1.8, 0.08, '#6f5238', { all: 1 }); W('glassPane', 0, a * 0.42, zf + S * 0.08, w * 0.56, 1.6, 0.03, '#fff', { all: 1 });
    }
    if (far) return;
    // 玄関・バルコニー・外構
    const ex = (r() < 0.5 ? -1 : 1) * w * 0.28; W('plain', ex, 1.05, zf + S * 0.05, 0.95, 2.1, 0.08, pick(r, ['#5b3a26', '#33383e', '#7a5a3a', '#8a2f2a']), { all: 1 }); W('plain', ex, 2.5, zf + S * 0.6, 2.1, 0.14, 1.3, '#d9d6cd', { all: 1 }); for (const k of [-0.9, 0.9]) W('plain', ex + k, 1.2, zf + S * 1.1, 0.11, 2.4, 0.11, '#d9d6cd', { all: 1 }); W('lamp', ex + 0.7, 2.0, zf + S * 0.08, 0.12, 0.2, 0.1, '#fff', { all: 1 }); W('plain', ex, 0.1, zf + S * 0.8, 1.7, 0.2, 1.2, '#b7b2a7');
    if (st < 0.7 && r() < 0.6) { W('plain', -ex * 0.7, 3.25, zf + S * 0.6, w * 0.42, 0.95, 1.1, pick(r, ['#ece9e1', '#6b5442', '#c9cdce']), { all: 1 }); }
    W('metal', w / 2 + 0.25, 0.4, -zf * 0.4, 0.32, 0.62, 0.8, '#dfe1e0', { all: 1 });
    const q = r(), f = zf + S * 2.6; if (q < 0.3) W('plain', -ex * 0.5, 0.55, f, w * 0.62, 1.1, 0.14, pick(r, ['#c5c0b5', '#a9a49a', '#d9cdb8']), { all: 1 }); else if (q < 0.62) W('plain', -ex * 0.5, 0.5, f, w * 0.62, 1.0, 0.55, pick(r, ['#4d6b35', '#456233', '#5d7a42'])); else if (q < 0.74) for (let i = 0; i < 6; i++) W('metal', -w / 2 + i * w / 6, 0.5, f, 0.05, 1, 0.05, '#e8e8e4', { all: 1 }); W('metal', ex + 1.1, 0.75, f, 0.22, 0.9, 0.16, '#8a3b30', { all: 1 });
    if (r() < 0.34) { const cx = ex > 0 ? -w * 0.3 : w * 0.3; carInto(b, M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2 * -S).setPosition(cx, 0.01, zf + S * 2.9)), pick(r, CARCOL), pick(r, CARK), 2); if (r() < 0.4) { W('metal', cx, 2.35, zf + S * 2.7, 2.7, 0.07, 4.6, '#9aa7ad', { all: 1 }); for (const k of [-1.2, 1.2]) W('metal', cx + k, 1.17, zf + S * 4.6, 0.08, 2.34, 0.08, '#7f868a', { all: 1 }); } }
    else if (r() < 0.6) tree(b, M, -ex, zf + S * 1.7, 1 + r() * 0.7, r, 'shrub');
  }
  const CARCOL = ['#eceeee', '#1b1f25', '#a8adb1', '#8d2320', '#23456f', '#e8e3d3', '#4d5b52', '#f3f3f1', '#5d6167', '#c7b79a', '#2e5f8a', '#7a1f2c'];

  // --- 畑・温室・農機など（20m角を1区画として置く） ---
  const tunnelG = (() => { const P = [], N = 9; for (const x of [-0.5, 0.5]) P.push(Array.from({ length: N }, (_, j) => { const t = j / (N - 1) * Math.PI; return [x, Math.sin(t), Math.cos(t)]; })); return surf(P, () => 'a').a; })();
  function greenhouse(b, M, x, z, L, w, h) { b.geo('glassPane', M.clone().multiply(scaleM(x, 0.05, z, L, h, w / 2)), tunnelG); for (const e of [-1, 0, 1]) { const Q = M.clone().multiply(new T.Matrix4().makeTranslation(x + e * L * 0.495, 0, z)); for (let j = 0; j < 8; j++) { const a = j / 8 * Math.PI, c = (j + 1) / 8 * Math.PI, p = [Math.cos(a) * w / 2, Math.sin(a) * h], q = [Math.cos(c) * w / 2, Math.sin(c) * h], l = Math.hypot(p[0] - q[0], p[1] - q[1]); b.box('metal', new T.Matrix4().makeRotationX(-Math.atan2(q[1] - p[1], q[0] - p[0])).setPosition(0, (p[1] + q[1]) / 2 + 0.05, (p[0] + q[0]) / 2).premultiply(Q), 0, 0, 0, 0.06, 0.05, l, '#dfe5e6', { all: 1 }); } } for (let i = -1; i < 2; i++) b.box('plain', M, x, 0.22, z + i * w * 0.27, L * 0.96, 0.4, w * 0.16, '#4f7d36'); }
  function crop(b, M, h, near, r) { // h=作物の種類(0..1) Mの原点=区画の中心、x方向がうね
    const row = (n, w, y, c, m = 'plain') => { for (let i = 0; i < n; i++) b.box(m, M, 0, y / 2 - 0.05, -10 + (i + 0.5) * 20 / n, 19.4, y, w, c); };
    if (!near) { if (h > 0.90) greenhouse(b, M, 0, 0, 18.5, 6, 2.7); return; }
    if (h < 0.20) for (let i = 0; i < 26; i++) tuft(b, M, -9.4 + (i % 13) * 1.55, i < 13 ? -4.5 : 4.5, 2.2, 0.75, i % 2 ? '#f3e58e' : '#e4db7c', r); // 稲
    else if (h < 0.36) { row(8, 0.85, 0.26, '#7d674c'); for (let i = 0; i < 36; i++) b.geo('plain', M.clone().multiply(scaleM(-9 + (i % 9) * 2.2, 0.32, -6.2 + (i / 9 | 0) * 5, 0.34, 0.22, 0.34)), sphereG, i % 3 ? '#86a75c' : '#9dbb6e'); } // キャベツ
    else if (h < 0.50) row(9, 0.75, 0.62, '#5f8a3c'); // 大豆
    else if (h < 0.60) { row(7, 1.0, 0.2, '#2a2b2c', 'gloss'); for (let i = 0; i < 28; i++) tuft(b, M, -9 + (i % 7) * 3, -8.4 + (i / 7 | 0) * 5.7, 0.7, 0.45, '#cfe59b', r); } // 黒マルチ
    else if (h < 0.68) for (const x of [-6, 0, 6]) for (const z of [-6, 0, 6]) { tree(b, M, x, z, 2.7, r, 'cherry', 1); } // 梨園
    else if (h < 0.76) for (let i = 0; i < 30; i++) tuft(b, M, -9 + (i % 10) * 2, -7 + (i / 10 | 0) * 7, 1.5, 1.9, i % 2 ? '#c3dd84' : '#a9c96c', r); // とうもろこし
    else if (h < 0.83) for (let i = 0; i < 5; i++) b.cyl('plain', M, -7 + i * 3.4, 0.55, ((i * 7) % 5) * 3 - 6, 0.6, 0.6, 1.2, '#d8c47c', 14, [Math.PI / 2, 0, i]); // わらロール
    else if (h > 0.90) for (const z of [-6.6, 0, 6.6]) greenhouse(b, M, 0, z, 18.5, 5.4, 2.6); // いちごの温室
    if (h > 0.2 && h < 0.24) { b.box('plain', M, 6, 0.9, 3, 0.07, 1.9, 0.07, '#7a5a3a', { all: 1 }); b.box('plain', M, 6, 1.3, 3, 0.07, 0.07, 1.5, '#7a5a3a', { all: 1 }); b.geo('plain', M.clone().multiply(scaleM(6, 1.25, 3, 0.16, 0.4, 0.3)), sphereG, '#b8443a'); b.geo('plain', M.clone().multiply(scaleM(6, 1.85, 3, 0.16, 0.18, 0.16)), sphereG, '#efe2c2'); b.cyl('plain', M, 6, 2.05, 3, 0.02, 0.36, 0.22, '#c9a55a', 14); } // かかし
    if (h > 0.485 && h < 0.5) tractor(b, M, 4, 0);
  }
  function tractor(b, M, x, z) { const Q = M.clone().multiply(new T.Matrix4().makeTranslation(x, 0, z)); b.geo('gloss', Q.clone().multiply(scaleM(0.75, 0.62, 0, 1.6, 0.72, 0.72)), boxG, '#c8322b'); b.box('gloss', Q, -0.6, 0.95, 0, 1.2, 0.5, 1.2, '#c8322b', { all: 1 }); for (const e of [-0.5, 0.5]) for (const k of [-1.1, 0]) b.box('metal', Q, k, 1.75, e, 0.06, 1.3, 0.06, '#222', { all: 1 }); b.box('gloss', Q, -0.55, 2.4, 0, 1.5, 0.08, 1.3, '#e8e6de', { all: 1 }); for (const e of [-1, 1]) { wheelInto(b, Q, -0.7, e * 0.75, 0.68, 1); wheelInto(b, Q, 1.2, e * 0.55, 0.4, 1); } }
  function vending(b, M, x, z, rot, r) { const Q = M.clone().multiply(new T.Matrix4().makeRotationY(rot).setPosition(x, 0, z)); b.box('gloss', Q, 0, 0.92, 0, 1.05, 1.84, 0.74, pick(r, ['#c8232b', '#f2f3f3', '#1d5fae']), { all: 1 }); b.box('lamp', Q, -0.08, 1.3, 0.375, 0.8, 0.78, 0.02, '#fff', { all: 1 }); for (let i = 0; i < 10; i++) b.box('gloss', Q, -0.4 + (i % 5) * 0.16, 1.15 + (i / 5 | 0) * 0.34, 0.395, 0.09, 0.2, 0.03, LOOK.top[i], { all: 1 }); b.box('plain', Q, 0, 0.35, 0.375, 0.7, 0.22, 0.03, '#17191c', { all: 1 }); }
  // 沿道の小物：ベンチ、花壇、バス停、ポスト、消火栓標識
  function streetItem(b, M, r) {
    const q = r();
    if (q < 0.24) { b.box('plain', M, 0, 0.45, 0, 1.7, 0.07, 0.45, '#9b7148', { all: 1 }); for (const x of [-0.7, 0.7]) b.box('metal', M, x, 0.22, 0, 0.07, 0.44, 0.4, '#33363a', { all: 1 }); }
    else if (q < 0.55) { b.box('plain', M, 0, 0.22, 0, 1.9, 0.44, 0.6, '#b9a48b', { all: 1 }); for (let i = 0; i < 6; i++) b.geo('plain', M.clone().multiply(scaleM(-0.75 + i * 0.3, 0.52, (i % 2) * 0.2 - 0.1, 0.17, 0.15, 0.17)), sphereG, ['#d8455a', '#f2c23a', '#6d9a48', '#f0f0ea', '#8a62b0', '#6d9a48'][i]); }
    else if (q < 0.7) vending(b, M, 0, 0, 0, r);
    else if (q < 0.8) { b.cyl('gloss', M, 0, 0.55, 0, 0.07, 0.09, 1.1, '#c8232b', 10); b.geo('gloss', M.clone().multiply(scaleM(0, 1.0, 0, 0.5, 0.6, 0.42)), boxG, '#c8232b'); }
    else if (q < 0.9) { b.cyl('metal', M, 0, 1.2, 0, 0.035, 0.035, 2.4, '#c5c9cc', 8); b.cyl('gloss', M, 0, 2.3, 0, 0.3, 0.3, 0.04, '#f2f3f3', 20, [Math.PI / 2, 0, 0]); b.box('gloss', M, 0, 1.5, 0, 0.42, 0.7, 0.05, '#e9ebeb', { all: 1 }); }
    else for (let i = 0; i < 3; i++) { const Q = M.clone().multiply(new T.Matrix4().makeRotationY(1.35).setPosition(i * 0.6 - 0.6, 0, 0)); for (const x of [-0.52, 0.52]) b.cyl('plain', Q, x, 0.33, 0, 0.33, 0.33, 0.035, '#1a1b1d', 14, [Math.PI / 2, 0, 0]); b.box('metal', Q, 0, 0.62, 0, 0.8, 0.04, 0.04, ['#2f5f9a', '#b8bcc0', '#a33b32'][i], { all: 1 }); b.box('metal', Q, 0.45, 0.95, 0, 0.05, 0.05, 0.5, '#c5c9cc', { all: 1 }); b.box('plain', Q, -0.3, 0.88, 0, 0.24, 0.06, 0.14, '#1a1b1d', { all: 1 }); }
  }

  // =========================================================================
  // 6. 宇都宮の街：200mごとの区画を近づいたら生成し、離れたら破棄する
  // =========================================================================
  await BOOT.step(0.60, '沿線の部品を並べています');
  const worldGroup = new T.Group(); scene.add(worldGroup);
  const frame = (s, lat = 0, y = 0, ground = false, rot = 0) => {
    const p = sampleRoute(s, lat);
    return new T.Matrix4().makeRotationY(p.heading + rot).setPosition(p.x, (ground ? terrainY(clamp(s, 0, ROUTE_LEN)) : p.y) + y, p.z);
  };
  const ID = new T.Matrix4();
  const WHITE = '#e9e9e4', YEL = '#e3b51c', CURB = '#bdbcb6', POLE = '#4b4137';

  // 信号のある交差点（出発直後のカーブ手前にも1基）
  const signals = [];
  STATIONS.forEach((st, i) => {
    if (i > 7) return;
    if (i === 0) { signals.push({ s: 77, half: 10, only: 1, cross: false }); signals.push({ s: 168, half: 11, cross: true }); return; }
    const nx = STATIONS[i + 1]; const s = i === 5 ? 2772 : st.s + 62; // 陽東キャンパスは停留場の西に陽東さくら通りの交差点
    if (i === 5) { signals.push({ s, half: 11, cross: true }); signals.push({ s: 3130, half: 11, cross: true }); return; }
    if (nx && isStreet(s) && nx.s - s > 80) signals.push({ s, half: 11, cross: true });
    if (nx && nx.s - st.s > 550 && isStreet(st.s) && isStreet(st.s + 400) && !inOver(st.s + 360) && !LIMIT_ZONES.some(z => Math.abs(z.s0 + 50 - st.s - 360) < 130)) signals.push({ s: st.s + 360, half: 11, cross: true });
  });
  // 清原から先は実際の信号交差点。side=道路のわきを走る区間（車用信号の柱の横位置を前後それぞれ持つ）
  for (const s of [7324, 7938]) signals.push({ s, half: s > 7900 ? 13 : 9, cross: true, side: { 1: 4.9, '-1': -15.8 } });
  for (const s of [8228, 9005]) signals.push({ s, half: 13, cross: true, side: { 1: s > 8300 ? -33.5 : 4.9, '-1': 7.3 } });
  for (const s of [10657, 11174, 11692, 12051, 12400]) signals.push({ s, half: 11, cross: true });
  signals.push({ s: 12890, half: 18, cross: false }); signals.push({ s: 13737, half: 11, cross: true });
  signals.forEach((g, i) => Object.assign(g, { off: i === 0 ? 0 : i * 9.7, isRed: false, isYellow: false, warned: false, speedWarned: false }));
  const crossings = signals.filter(g => g.cross && !g.side).map(g => g.s);
  const nearCross = (s, m = 11) => crossings.some(c => Math.abs(c - s) < m);
  const nearStation = (s, m) => STATIONS.some(t => t.sd.some(q => Math.abs(q - s) < m));
  // 範囲[a,b]から交差点を抜いた区間
  const cutRange = (a, b, half) => { let out = [[a, b]]; crossings.forEach(c => { out = out.flatMap(([p, q]) => c + half <= p || c - half >= q ? [[p, q]] : [[p, c - half], [c + half, q]].filter(r => r[1] - r[0] > 0.4)); }); return out; };

  // --- 小物 ---
  const cellH = i => { const X = (i % 4) / 4, Y = 1 - ((i >> 2) + 1) / 4; return [[X, Y], [X + 0.25, Y], [X + 0.25, Y + 0.25], [X, Y + 0.25]]; };
  const cellV = i => [[i / 16, 0], [(i + 1) / 16, 0], [(i + 1) / 16, 1], [i / 16, 1]];

  // --- 建物。M の原点=敷地中央, side=道路の向き(+1ならz+側が道路) ---
  function building(b, M, w, h, d, kind, r, side, shop) {
    if (kind === 'house') { if (!shop) return house(b, M, w, h, d, r, side, false); kind = 'plain'; h = 7.4; }
    if (kind === 'apart' && r() < 0.38) kind = 'brick'; else if (kind === 'office' && r() < 0.5) kind = r() < 0.55 ? 'ribbon' : 'panel';
    const tint = { apart: ['#ffffff', '#efe3d2', '#d9c4ac', '#e3e6e8', '#c9a58a'], hotel: ['#f4ead8', '#d8d4cc', '#b98f72', '#ffffff'], office: ['#ffffff', '#dfe3e4', '#cdbfae', '#b7a18c'], glass: ['#ffffff', '#e4f1f6'], house: ['#ffffff', '#efe2c8', '#dcd3c4', '#c7d2d3', '#e4cdb8'], factory: ['#ffffff', '#dfe8ec', '#ece6d4'], brick: ['#ffffff', '#e8cdb6', '#cdb2a0', '#d9d9d4', '#b98f72'], ribbon: ['#ffffff', '#e4ddd0', '#c9d3d8'], panel: ['#ffffff', '#e2e6e6', '#d6cfc2', '#8f979c'], plain: ['#efe9dc', '#d9d3c7', '#c7d2d3', '#e4cdb8'], louver: ['#ffffff'] }[kind];
    const c = tint[r() * tint.length | 0], z1 = side * d / 2, base = shop ? 3.8 : 0;
    b.box(kind, M, 0, base + (h - base) / 2, 0, w, h - base, d, c, { uvs: 1 / 13, top: '#9b9a95' });
    if (shop) { // 1階店舗：ガラス、庇、看板
      b.box('plain', M, 0, base / 2, 0, w - 0.3, base, d - 0.5, '#8d867c');
      b.box('glass', M, 0, 1.45, z1 - side * 0.14, w - 1.2, 2.7, 0.2, '#ffffff', { uvs: 1 / 13 });
      b.box('plain', M, 0, base - 0.05, z1 + side * 0.35, w, 0.22, 1.1, '#d9d6cd', { all: 1 });
      const n = Math.max(1, Math.floor(w / 6.5));
      for (let i = 0; i < n; i++) b.box('sign', M, (i - (n - 1) / 2) * (w / n), base - 0.65, z1 + side * 0.16, Math.min(2.7, w / n - 1), 1.15, 0.12, '#fff', { cell: cellH(r() * 16 | 0), all: 1 });
      if (r() < 0.6 && h > 12) b.box('vsign', M, (r() < 0.5 ? -1 : 1) * (w / 2 - 0.5), 9.2, z1 + side * 0.7, 0.28, 6.4, 1.0, '#fff', { cell: cellV(r() * 16 | 0), all: 1 });
    }
    if (kind === 'house') { // 寄棟風の屋根
      const rc = ['#5b5f66', '#6d5146', '#474b52', '#7c6a58'][r() * 4 | 0], e = 0.6, hw = w / 2 + e, hd = d / 2 + e, y = h, t = h + d * 0.28, rx = Math.max(0.2, hw - hd);
      b.quad('plain', M, [[-hw, y, hd], [hw, y, hd], [rx, t, 0], [-rx, t, 0]], rc); b.quad('plain', M, [[hw, y, -hd], [-hw, y, -hd], [-rx, t, 0], [rx, t, 0]], rc);
      b.quad('plain', M, [[hw, y, hd], [hw, y, -hd], [rx, t, 0], [rx, t, 0]], rc); b.quad('plain', M, [[-hw, y, -hd], [-hw, y, hd], [-rx, t, 0], [-rx, t, 0]], rc);
      return;
    }
    if (kind === 'plain') for (const x of [-0.3, 0, 0.3]) { b.box('gloss', M, x * w, 5.6, z1 + side * 0.02, w * 0.2, 1.3, 0.1, '#33424d', { all: 1 }); b.box('plain', M, x * w, 4.86, z1 + side * 0.08, w * 0.22, 0.12, 0.18, '#f0eee8', { all: 1 }); }
    if (h > 26 && w > 13 && r() < 0.35) { b.box(kind, M, -w * 0.08, h + 3.3, -side * d * 0.1, w * 0.7, 6.5, d * 0.66, c, { uvs: 1 / 13, top: '#9b9a95' }); for (let i = 0; i < 4; i++) b.box('plain', M, -w / 2 + 1.4 + i * w * 0.24, h + 0.85, z1 - side * 1.1, w * 0.15, 0.7, 0.8, '#4d6b35', { all: 1 }); }
    if (h > 11 && h < 34 && r() < 0.3) { const e = w / 2 + 0.9; for (let f = 0; f < Math.floor((h - 1) / 3.25); f++) { b.box('metal', M, e, f * 3.25 + 3.25, 0, 1.7, 0.14, 4.6, '#a9aeb1', { all: 1 }); b.box('metal', new T.Matrix4().makeRotationX(f % 2 ? 0.66 : -0.66).setPosition(e, f * 3.25 + 1.65, 0).premultiply(M), 0, 0, 0, 1.2, 0.12, 4.9, '#8c9296', { all: 1 }); b.box('metal', M, e + 0.82, f * 3.25 + 3.8, 0, 0.05, 1.1, 4.6, '#c3c8ca', { all: 1 }); } } // 外階段
    if (h > 18 && r() < 0.4) { b.cyl('metal', M, w * 0.3, h + 4.5, 0, 0.05, 0.08, 7, '#c9cccd', 6); for (const y of [5, 6, 7]) b.box('metal', M, w * 0.3, h + y, 0, 1.6 - (y - 5) * 0.4, 0.05, 0.05, '#c9cccd', { all: 1 }); }
    if (kind === 'apart') for (let f = 1; f * 3.25 + base < h - 1; f++) b.box('plain', M, 0, base + f * 3.25 + 0.4, z1 + side * 0.55, w - 0.3, 0.95, 1.1, c, { all: 1 });
    // パラペット・塔屋・室外機・受水槽
    b.box('plain', M, 0, h + 0.35, z1 - side * 0.15, w, 0.7, 0.3, c); b.box('plain', M, 0, h + 0.35, -z1 + side * 0.15, w, 0.7, 0.3, c);
    for (const k of [-1, 1]) b.box('plain', M, k * (w / 2 - 0.15), h + 0.35, 0, 0.3, 0.7, d - 0.6, c);
    if (w > 9 && kind !== 'factory') {
      b.box('plain', M, w * 0.22, h + 1.5, -side * d * 0.12, 4.2, 3, 4, '#cfccc4');
      if (r() < 0.6) b.cyl('plain', M, -w * 0.24, h + 1.5, 0, 1.1, 1.1, 2, '#dfe3e4', 10);
      for (let i = 0; i < 3; i++) b.box('metal', M, -w * 0.1 + i * 1.6, h + 0.55, side * d * 0.2, 1.1, 1.1, 0.9, '#b7babb');
      if (h > 22 && r() < 0.4) b.box('sign', M, 0, h + 2.4, z1 - side * 0.6, Math.min(w * 0.6, 6.8), 3.4, 0.4, '#fff', { cell: cellH(r() * 16 | 0), all: 1 });
    }
  }

  // --- 停留場（対向式ホーム、黒い上屋、黄色いサイン） ---
  function stationSign(st) {
    const [c, x] = makeCanvas(768, 160);
    x.fillStyle = '#17181b'; x.fillRect(0, 0, 768, 160); x.fillStyle = '#f7c600'; x.fillRect(0, 0, 148, 160); x.fillRect(0, 148, 768, 12);
    x.fillStyle = '#17181b'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 78px ${JP}`; x.fillText(st.code, 74, 80);
    x.fillStyle = '#fff'; x.font = `700 ${Math.min(66, 570 / st.name.length)}px ${JP}`; x.fillText(st.name, 458, 78);
    const t = toTex(c, false); return new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.4 });
  }
  function station(b, st, grp, r) {
    const sm = stationSign(st); grp.userData.own.push(sm);
    const L = st.code === '01' ? 36 : 31;
    for (const k of [-1, 1]) {
      const M = frame(st.sd[k < 0 ? 0 : 1], k * 4.3);
      b.box('plain', M, 0, 0.16, 0, L, 0.32, 2.3, '#c9c7c0', { all: 1 }); b.flat('pave', M, 0, 0.325, 0, L, 2.28, '#f0ece4', 0.35);
      b.flat('paint', M, 0, 0.33, -k * 0.78, L, 0.3, YEL); b.flat('paint', M, 0, 0.33, -k * 1.1, L, 0.09, WHITE);
      for (const e of [-1, 1]) b.quad('plain', M, e > 0 ? [[L / 2 + 3, 0.02, 1.1], [L / 2 + 3, 0.02, -1.1], [L / 2, 0.32, -1.1], [L / 2, 0.32, 1.1]] : [[-L / 2 - 3, 0.02, -1.1], [-L / 2 - 3, 0.02, 1.1], [-L / 2, 0.32, 1.1], [-L / 2, 0.32, -1.1]], '#bdbab2');
      const np = () => { const n = st.code === '01' ? 13 : 3 + (r() * 5 | 0); for (let i = 0; i < n; i++) person(b, M.clone().multiply(new T.Matrix4().makeTranslation(-9 + r() * 18, 0.32, k * (r() * 0.5 - 0.1)).multiply(new T.Matrix4().makeRotationY(r() * 6))), 0, 0, r); };
      if (SHELTER3) { // GLB の上屋を2〜3連で並べる（モジュールは +z が車道側）
        const m = L > 32 ? 3 : 2, R = k > 0 ? M : M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI)), at = (x, y = 0, z = 0) => R.clone().multiply(new T.Matrix4().makeTranslation(x, y, z));
        for (let i = 0; i < m; i++) { const x = (i - (m - 1) / 2) * 11; b.inst('Shelter', at(x)); const q = new T.Mesh(new T.BoxGeometry(2.9, 0.6, 0.06), sm); q.applyMatrix4(at(x, 2.64, 0.80)); q.castShadow = true; grp.add(q); }
        b.inst('Kiosk', at(m > 2 ? -5.5 : 0));
        for (const e of [-1, 1]) { const t = new T.Mesh(new T.BoxGeometry(0.07, 0.42, 1.7), sm); t.applyMatrix4(at(e * (m * 5.5 - 0.12), 2.72, 0)); grp.add(t); }
        b.box('metal', M, 0, 0.95, k * 1.08, L, 0.06, 0.06, '#8c9094', { all: 1 }); for (let i = 0; i <= L / 2; i++) b.box('metal', M, -L / 2 + i * 2, 0.65, k * 1.08, 0.05, 0.66, 0.05, '#8c9094');
        np(); continue;
      }
      const n = L > 32 ? 8 : 6, CL = L > 32 ? 32 : 22;
      for (let i = 0; i < n; i++) b.box('metal', M, -CL / 2 + 1 + i * (CL - 2) / (n - 1), 1.65, k * 0.9, 0.13, 2.7, 0.13, '#2a2b2e');
      b.box('metal', M, 0, 3.07, k * 0.1, CL, 0.14, 2.2, '#2f3134', { all: 1 }); b.box('lamp', M, 0, 2.98, k * 0.1, CL - 1, 0.04, 0.12, '#fff', { all: 1 });
      b.box('glassPane', M, 0, 1.5, k * 1.0, CL - 2, 1.7, 0.04, '#fff', { all: 1 });
      b.box('metal', M, 0, 0.95, k * 1.08, L, 0.06, 0.06, '#8c9094', { all: 1 });
      for (let i = 0; i <= L / 2; i++) b.box('metal', M, -L / 2 + i * 2, 0.65, k * 1.08, 0.05, 0.66, 0.05, '#8c9094');
      for (const x of [-5, 5]) { b.box('plain', M, x, 0.72, k * 0.6, 3.2, 0.08, 0.44, '#a77a4c', { all: 1 }); b.box('metal', M, x, 0.5, k * 0.6, 2.6, 0.36, 0.1, '#2a2b2e'); }
      const f = -k; // 線路側に向けて駅名標
      const q = new T.Mesh(new T.BoxGeometry(4.4, 0.92, 0.08), sm); q.applyMatrix4(new T.Matrix4().makeTranslation(0, 2.35, k * 0.92).premultiply(M)); if (f < 0) q.rotateY(0); grp.add(q);
      for (const e of [-1, 1]) { const t = new T.Mesh(new T.BoxGeometry(0.1, 0.5, 2.0), sm); t.applyMatrix4(new T.Matrix4().makeTranslation(e * (CL / 2 + 0.05), 2.72, k * 0.05).premultiply(M)); grp.add(t); }
      np();
    }
  }

  // --- 架線柱：線路間のセンターポール、照明つき ---
  function catenary(b, s, lamp) {
    const M = frame(s);
    if (POLE3) { b.inst('Pole', M); if (lamp) { b.inst('PoleLamp', M); b.flat('pool', M, 0, 0.06, 0, 20, 15, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); } return; }
    b.cyl('metal', M, 0, 3.4, 0, 0.09, 0.13, 6.8, POLE, 9); b.box('metal', M, 0, 5.75, 0, 0.09, 0.09, 5.2, POLE, { all: 1 });
    for (const k of [-1, 1]) { b.cyl('metal', M, 0, 6.15, k * 0.95, 0.025, 0.025, 2.05, POLE, 5, [k * 1.95, 0, 0]); b.cyl('plain', M, 0, 5.35, k * 1.75, 0.04, 0.04, 0.6, '#d9d3c5', 6); }
    if (lamp) b.flat('pool', M, 0, 0.06, 0, 20, 15, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    if (lamp) for (const k of [-1, 1]) { b.box('metal', M, 0, 6.85, k * 0.75, 0.16, 0.08, 1.5, POLE, { all: 1 }); b.box('lamp', M, 0, 6.79, k * 1.1, 0.13, 0.04, 0.7, '#fff', { all: 1 }); }
  }
  function streetLamp(b, s, k) {
    const M = frame(s, k * 12.9);
    b.cyl('metal', M, 0, 4.4, 0, 0.07, 0.11, 8.8, POLE, 8); b.box('metal', M, 0, 8.75, -k * 1.2, 0.1, 0.09, 2.5, POLE, { all: 1 }); b.box('lamp', M, 0, 8.68, -k * 2.1, 0.24, 0.06, 0.8, '#fff', { all: 1 });
    b.flat('pool', M, 0, 0.05, -k * 2.6, 19, 15, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }

  // --- 交差点 ---
  function crossing(b, s, r) {
    const M = frame(s, 0, 0, true), tk = '#efefec';
    for (const k of [-1, 1]) {
      if (s > 5000) b.flat('asphalt', M, 0, -0.012, k * 18.5, 15, 13, '#e6e6e4'); else { b.flat('asphalt', M, 0, -0.012, k * 82, 15, 140, '#e6e6e4'); b.flat('paint', M, 0, 0.02, k * 90, 0.15, 118, YEL); }
      if (s < 5000) for (const e of [-1, 1]) { b.flat('paint', M, e * 6.2, 0.02, k * 88, 0.15, 124, tk); b.flat('pave', M, e * 8.9, 0.08, k * 86, 2.8, 140, '#ddd8cf'); }
      for (let i = 0; i < 9; i++) b.flat('paint', M, -6 + i * 1.5, 0.02, k * 15.2, 0.75, 3.4, tk);          // 脇道の横断歩道
      b.flat('paint', M, k * 3.1, 0.02, k * 19.4, 5.8, 0.42, tk);
      for (let z = 4.4; z < 12.0; z += 1.1) for (const e of [-1, 1]) b.flat('paint', M, k * 9.4, 0.03, e * z, 3.2, 0.55, tk); // 本線の横断歩道
      b.flat('paint', M, -k * 12.6, 0.03, -k * 8.0, 0.45, 7.2, tk);                                     // 停止線
      b.flat('paint', M, -k * 11.6, 0.045, -k * 1.75, 0.4, 2.6, tk);
      // 車線の矢印
      for (const z of LANES) { const x = -k * 22, zz = -k * z; b.flat('paint', M, x, 0.03, zz, 3.4, 0.16, tk); const t = k * 1; b.quad('paint', M, [[x + t * 1.7, 0.03, zz + t * 0.42], [x + t * 3.1, 0.03, zz], [x + t * 3.1, 0.03, zz], [x + t * 1.7, 0.03, zz - t * 0.42]], tk, undefined, true); }
    }
  }
  // 灯器は色が変わるので区画と別に持つ
  const lampOff = { g: new T.Color(0x04261c), y: new T.Color(0x2a1f02), r: new T.Color(0x2c0505) }, lampOn = { g: new T.Color(0x18ffb0), y: new T.Color(0xffc21a), r: new T.Color(0xff2418) };
  const lensG = new T.CircleGeometry(0.17, 18).rotateY(-Math.PI / 2);
  // LED の粒が並んだレンズ。色は素材側で変える
  const ledDots = (() => { const [c, x] = makeCanvas(128, 128); x.fillStyle = '#3a3a3a'; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 11; i++) for (let j = 0; j < 11; j++) { const u = (i + 0.5 + (j % 2) * 0.5) * 11.6, v = (j + 0.5) * 11.6, g = x.createRadialGradient(u, v, 0, u, v, 6.4); g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#e4e4e4'); g.addColorStop(1, 'rgba(120,120,120,0)'); x.fillStyle = g; x.fillRect(u - 7, v - 7, 14, 14); } return toTex(c, false); })();
  const lampMat = () => new T.MeshBasicMaterial({ map: ledDots });
  const arrowG = (() => { const S = new T.Shape(); [[-0.045, -0.13], [0.045, -0.13], [0.045, 0.02], [0.12, 0.02], [0, 0.15], [-0.12, 0.02], [-0.045, 0.02]].forEach(([u, v], i) => i ? S.lineTo(u, v) : S.moveTo(u, v)); const g = new T.ShapeGeometry(S), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2.4 + 0.5, u.getY(i) * 2.4 + 0.5); return g.rotateY(-Math.PI / 2); })();
  signals.forEach(g => {
    const G = new T.Group(), b = new Batch(), lb = new Batch(); g.group = G;
    g.gM = lampMat(); g.yM = lampMat(); g.rM = lampMat(); g.aM = lampMat(); // aM=電車用の黄色い矢印（進行できるとき点灯）
    const lens = (M, x, y, z, m, sc = 1, geo = lensG) => lb.geo(m, M.clone().multiply(scaleM(x, y, z, sc, sc, sc)), geo);
    for (const k of g.only ? [1] : [1, -1]) {
      const R = new T.Matrix4().makeRotationY(k > 0 ? 0 : Math.PI);
      if (g.cross) { // 日本式の横型三灯（左から青・黄・赤）
        const M = frame(g.s).multiply(R).multiply(new T.Matrix4().makeTranslation(13, 0, g.side ? g.side[k] : -13.1));
        if (SIGNAL3) b.inst('RoadSignal', M); else {
        b.cyl('metal', M, 0, 3.4, 0, 0.09, 0.13, 6.8, POLE, 9); b.box('metal', M, 0, 6.3, 2.7, 0.1, 0.1, 5.4, POLE, { all: 1 });
        b.box('metal', M, -0.05, 5.95, 4.7, 0.24, 0.48, 1.5, '#d8dadb', { all: 1 }); }
        lens(M, -0.18, 5.95, 4.23, 'gM'); lens(M, -0.18, 5.95, 4.7, 'yM'); lens(M, -0.18, 5.95, 5.17, 'rM');
      }
      // 電車用信号：線路左の柱に縦型で大きめ
      const M = frame(g.s - k * (g.half - 1), 0).multiply(R).multiply(new T.Matrix4().makeTranslation(0, 0, -3.75));
      if (SIGNAL3) { b.inst('TramSignal', M); lens(M, -0.16, 2.68, 0, 'aM', 1, arrowG); } else {
      b.cyl('metal', M, 0, 2.2, 0, 0.07, 0.09, 4.4, POLE, 8); b.box('plain', M, 0, 3.8, 0, 0.26, 1.75, 0.62, '#101215', { all: 1 }); b.box('sign', M, 0, 2.6, 0, 0.05, 0.01, 0.01); }
      lens(M, -0.15, 4.35, 0, 'rM', 1.3); lens(M, -0.15, 3.8, 0, 'yM', 1.3); lens(M, -0.15, 3.25, 0, 'gM', 1.3);
    }
    b.build(G); worldGroup.add(G);
    for (const m in lb.g) { const q = lb.g[m], h = new T.BufferGeometry(); h.setAttribute('position', new T.Float32BufferAttribute(q.p, 3)); h.setAttribute('uv', new T.Float32BufferAttribute(q.u, 2)); h.setIndex(q.i); const o = new T.Mesh(h, g[m]); o.matrixAutoUpdate = false; G.add(o); }
  });

  // 速度制限標識（曲線の手前＝予告、入口＝本標）
  function limitSignTex(txt, sub, pre) {
    const [c, x] = makeCanvas(256, 320);
    x.fillStyle = pre ? '#f7c600' : '#ffffff'; x.fillRect(0, 0, 256, 320); x.strokeStyle = '#15171a'; x.lineWidth = 12; x.strokeRect(6, 6, 244, 308);
    x.fillStyle = '#15171a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 168px "Helvetica Neue",Arial,sans-serif'; x.fillText(txt, 128, 128);
    x.fillRect(0, 226, 256, 94); x.fillStyle = '#fff'; x.font = `800 ${sub.length > 4 ? 42 : 54}px ${JP}`; x.fillText(sub, 128, 274);
    return new T.MeshStandardMaterial({ map: toTex(c, false), roughness: 0.4, emissive: 0xffffff, emissiveMap: toTex(c, false), emissiveIntensity: 0.25 });
  }
  LIMIT_ZONES.forEach(z => {
    for (const d of [1, -1]) {
      const at = d > 0 ? z.s0 : z.s1, lat = -d * 3.75;
      const put = (s, m, w) => {
        const M = frame(s, 0).multiply(new T.Matrix4().makeRotationY(d > 0 ? 0 : Math.PI)).multiply(new T.Matrix4().makeTranslation(0, 0, -3.75));
        const g = new T.Group(); g.applyMatrix4(M); worldGroup.add(g);
        addMesh(new T.CylinderGeometry(0.045, 0.045, 3.3, 8), std('#c5c8ca', 0.6, 0.4), 0, 1.65, 0, g);
        const p = addMesh(new T.PlaneGeometry(w, w * 1.25), m, -0.06, 2.85, 0, g, false); p.rotation.y = -Math.PI / 2;
        const bk = addMesh(new T.PlaneGeometry(w, w * 1.25), std('#777', 0.5, 0.5), -0.04, 2.85, 0, g, false); bk.rotation.y = Math.PI / 2;
      };
      put(at - d * 2, limitSignTex(String(z.kmh), 'km/h', false), 0.95);
      const pre = at - d * (z.R < 30 ? 24 : 110); if (pre > 2) put(pre, limitSignTex(String(z.kmh), '曲線予告', true), 0.8);
    }
  });

  // --- 宇都宮駅東口：JR駅舎・新幹線高架・宮みらいライトヒル・ライトキューブ・ウツノミヤテラス ---
  function bigSign(grp, text, w, h, x, y, z, ry, bg = '#ffffff', fg = '#1c1f23') {
    const [c, q] = makeCanvas(1024, Math.round(1024 * h / w)); q.fillStyle = bg; q.fillRect(0, 0, 1024, c.height); q.fillStyle = fg; q.textAlign = 'center'; q.textBaseline = 'middle';
    q.font = `800 ${Math.min(c.height * 0.72, 960 / text.length)}px ${JP}`; q.fillText(text, 512, c.height / 2);
    const t = toTex(c, false), m = new T.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.5 }); grp.userData.own.push(m);
    const p = new T.Mesh(new T.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.y = ry; grp.add(p);
  }
  function terminus(b, grp, r) {
    const M = ID;
    stationQuarter(b, r);
    // 広場の舗装と鬼怒通りの駅前端
    b.flat('pave', M, 4, -0.03, 45, 160, 210, '#f0e8dc', 0.22); b.flat('asphalt', M, -22, 0.0, 103, 96, 24.4, '#fff');
    b.flat('pave', M, -10, 0.12, 117.2, 120, 4, '#e2dcd2', 0.22); b.flat('asphalt', M, -52, 0.01, 78, 34, 40, '#fff');
    for (const z of [-1, 1]) { for (let x = -60; x < 20; x += 10) b.flat('paint', M, x, 0.03, 103 + z * 8.8, 5, 0.15, WHITE); b.flat('paint', M, -20, 0.03, 103 + z * 11.9, 80, 0.15, WHITE); }
    // 分岐器（シーサスクロッシング）
    for (const e of [-1, 1]) for (const g of [-0.53, 0.53]) { const a = [-1.75 * e + g, 50], c = [1.75 * e + g, 70], w = 0.05; b.quad('rail', M, [[a[0] - w, 0.04, a[1]], [c[0] - w, 0.04, c[1]], [c[0] + w, 0.04, c[1]], [a[0] + w, 0.04, a[1]]], '#fff', undefined, true); }
    // 車止め
    for (const x of [-1.75, 1.75]) { b.box('plain', M, x, 0.55, -1.5, 2.2, 1.1, 0.5, '#c94a2f'); b.box('plain', M, x, 0.75, -1.22, 2.2, 0.25, 0.05, '#f4f4f4'); }
    // ウツノミヤテラス：低層商業＋ホテル棟（14階）
    b.box('glass', M, 34, 9, 24, 44, 18, 78, '#ffffff', { uvs: 1 / 13 }); b.box('plain', M, 34, 4.7, 24, 47, 0.7, 81, '#f2f0ea'); b.box('plain', M, 34, 18.3, 24, 46, 0.8, 80, '#f2f0ea'); b.box('plain', M, 34, 9.4, 24, 45, 0.5, 79, '#e3dfd5');
    b.box('hotel', M, 38, 35, 20, 24, 34, 60, '#f1e7d6', { uvs: 1 / 13 }); b.box('plain', M, 38, 52.6, 20, 25, 1.2, 61, '#d9d2c4'); b.box('plain', M, 38, 54.6, 14, 14, 3.6, 24, '#cbc7be');
    for (let z = -12; z <= 60; z += 9) b.cyl('plain', M, 11.2, 2.2, z, 0.28, 0.28, 4.4, '#e8e4da', 10);
    bigSign(grp, 'ウツノミヤテラス', 17, 2.0, 11.7, 12.4, 26, -Math.PI / 2, '#33291f', '#fff'); bigSign(grp, 'UTSUNOMIYA TERRACE', 18, 1.8, 34, 12.6, 63.2, 0, '#33291f', '#fff'); bigSign(grp, 'HOTEL', 9, 2.4, 25.9, 48, 36, -Math.PI / 2, '#f1e7d6', '#5a3b20');
    // ライトキューブ宇都宮：木質ルーバー＋白い大屋根
    b.box('louver', M, -40, 12, -36, 48, 24, 62, '#ffffff', { uvs: 1 / 13, top: '#e6e3db' }); b.box('plain', M, -39, 24.8, -35, 53, 1.6, 67, '#f6f4ee', { all: 1 }); b.box('glass', M, -39, 3, -35, 50, 6, 64.4, '#fff', { uvs: 1 / 13 }); b.box('plain', M, -39, 6.4, -35, 52, 0.6, 66, '#f6f4ee', { all: 1 });
    bigSign(grp, 'ライトキューブ宇都宮', 22, 2.2, -13.8, 9.2, -30, Math.PI / 2, '#f6f4ee', '#3a2b1d'); bigSign(grp, 'LIGHT CUBE UTSUNOMIYA', 24, 2.0, -40, 9.2, -3.4, 0, '#f6f4ee', '#3a2b1d');
    // 宮みらいライトヒル：芝の段々テラスと大階段
    for (let i = 0; i < 5; i++) { const x = -20 - i * 7; b.box('plain', M, x - 14 + i * 3.5, 0.6 + i * 1.2, 24, 42 - i * 7, 1.2, 42 - i * 2, '#d8d1c3'); b.flat('grass', M, x + 5.2 - 0, 1.23 + i * 1.2, 24, 3.4, 40 - i * 2, '#eaffc4', 0.15); }
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) tree(b, new T.Matrix4().makeTranslation(-15.5 - i * 7, 1.2 + i * 1.2, 0), 0, 10 + j * 13 + (i % 2) * 4, 5 + r() * 2, r);
    for (const [x, z] of [[-9, 2], [-9, 20], [-9, 38], [-9, 56], [9, -20], [9, -32], [-12, 72], [-26, 74], [12, 74]]) tree(b, M, x, z, 6.5 + r() * 2, r);
    for (let i = 0; i < 26; i++) person(b, new T.Matrix4().makeRotationY(r() * 6).setPosition(-9.5 - r() * 3 + (i % 5 === 0 ? 17.5 : 0), 0, -14 + r() * 84), 0, 0, r);
    // JR宇都宮駅と東北新幹線の高架
    b.box('office', M, -92, 11, 22, 26, 22, 120, '#f0e9dc', { uvs: 1 / 13 }); b.box('glass', M, -78.6, 10, 30, 2, 15, 60, '#fff', { uvs: 1 / 13 }); b.box('plain', M, -90, 22.6, 22, 32, 1.2, 124, '#8f9599');
    bigSign(grp, '宇都宮駅', 20, 4.4, -77.4, 15.0, 30, Math.PI / 2, '#ffffff', '#0a7a3c'); bigSign(grp, 'Utsunomiya Station', 20, 1.7, -77.4, 11.6, 30, Math.PI / 2, '#ffffff', '#333');
    b.box('plain', M, -64, 6.6, 26, 28, 0.8, 9, '#e6e1d6', { all: 1 }); for (const x of [-74, -64, -54]) b.cyl('plain', M, x, 3.1, 26, 0.4, 0.4, 6.4, '#cfcac0', 10); b.box('glassPane', M, -64, 7.6, 30.4, 28, 1.2, 0.06, '#fff', { all: 1 });
    b.box('plain', M, -120, 13, 0, 13, 1.8, 900, '#c3c1bb', { all: 1 }); for (const e of [-1, 1]) b.box('plain', M, -120 + e * 6.4, 14.8, 0, 0.3, 2.2, 900, '#d6d4ce', { all: 1 });
    for (let z = -430; z <= 440; z += 22) b.box('plain', M, -120, 6, z, 9, 12.4, 2.4, '#b6b4ae');
    for (let i = 0; i < 6; i++) { const z = -70 + i * 25.4; b.box('gloss', M, -118, 15.9, z, 3.3, 3.2, 25, i ? '#f3f5f6' : '#127a55', { all: 1 }); b.box('gloss', M, -116.32, 15.0, z, 0.04, 0.4, 25, '#e0607e', { all: 1 }); b.box('gloss', M, -116.31, 16.4, z, 0.04, 0.6, 22, '#1d2a33', { all: 1 }); }
    // 通りの南側と背景
    const row = [['hotel', 40, 24], ['office', 32, 20], ['apart', 44, 24], ['hotel', 37, 20], ['glass', 28, 26]]; let x = -52;
    for (const [k, h, w] of row) { building(b, new T.Matrix4().makeTranslation(x + w / 2, 0, 130), w - 1.5, h, 20, k, r, -1, true); x += w; }
    for (const [k, h, X, Z, w] of [['apart', 46, 88, 20, 30], ['hotel', 38, 86, -46, 26], ['office', 30, 34, -62, 34], ['apart', 42, -6, -120, 40], ['hotel', 34, 60, -120, 30], ['office', 26, -50, -122, 34], ['apart', 38, -20, 176, 36], ['office', 28, 30, 180, 30]]) building(b, new T.Matrix4().makeTranslation(X, 0, Z), w, h, 24, k, r, 1, false);
    for (let i = 0; i < 4; i++) carStatic(b, new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(-60 + i * 5.4, 0.01, 74), ['#16181c', '#e8e6df', '#f3c400', '#24364f'][i]);
  }
  let carNo = 0;
  const carStatic = (b, M, hex) => carInto(b, M, hex, CARK[carNo++ % 7], 1);

  // --- 大通りの裏に広がる住宅街：碁盤目の生活道路と家並み ---
  const KEEP = [{ k: -1, a: 940, b: 1080, l0: 112, l1: 228 }, { k: 1, a: 2745, b: 2800, l0: 60, l1: 330 }]; // 駅東公園・ベルモール
  function homes(b, M, r, far) {
    const q = r();
    if (q < 0.06) { b.flat('asphalt', M, 0, -0.02, 0, 15, 12, '#dcdcda'); for (let i = -1; i < 2; i++) if (r() < 0.7) carStatic(b, M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(i * 4, 0, 0)), CARC[r() * 7 | 0]); }
    else if (q < 0.13) building(b, M, 15, 9.75 + (r() * 3 | 0) * 3.25, 11, 'apart', r, r() < 0.5 ? 1 : -1, false);
    else if (q < 0.93) { house(b, M, 9 + r() * 4, 5.4 + r() * 0.8, 7.5 + r() * 2, r, 1, far); if (r() < 0.22) tree(b, M, 7.5, 5, 3.5 + r() * 2.5, r, null, 1); }
    else for (let i = 0; i < 3; i++) tree(b, M, -5 + i * 5, r() * 6 - 3, 4 + r() * 4, r, null, 1);
  }
  function backstreets(b, A, Z, r) {
    for (const k of [-1, 1]) {
      const from = k < 0 ? 210 : 175, a = Math.max(A, from); if (a >= Z) continue;
      const busy = (s, l) => crossings.some(c => Math.abs(c - s) < 19 && l < 162) || Math.abs(s - OVER.c) < 46 || KEEP.some(q => q.k === k && s > q.a - 6 && s < q.b + 6 && l > q.l0 - 8 && l < q.l1 + 8);
      for (const l of [81, 165, 237, 309]) for (let s = a; s < Z; s += 10) if (!busy(s + 5, l)) b.ribbon('asphalt', s, Math.min(Z, s + 10), k * l - 2.6, k * l + 2.6, -0.03, '#e4e4e2');
      for (let s = Math.ceil(a / 40) * 40; s < Z; s += 40) {
        for (let l = 81; l < 320; l += 24) if (!busy(s, l + 12)) b.flat('asphalt', frame(s, k * (l + 12)), 0, -0.025, 0, 5, 24, '#e4e4e2');
        for (const d of [11.5, 28.5]) for (const base of [93, 165, 237]) for (let j = 0; j < 4; j++) { const l = base + (base === 93 ? 1 + j * 16.5 : 11 + j * 16.5), S = s + d; if (S < Z && !busy(S, l)) homes(b, frame(S, k * l), r, l > 135); }
      }
    }
  }
  function stationQuarter(b, r) { // 駅の西側と南北
    b.flat('lot', ID, -110, -0.07, 0, 380, 900, '#c9c6be');
    for (let z = -400; z <= 400; z += 40) b.flat('asphalt', ID, -205, -0.03, z, 150, 5, '#e4e4e2'); for (const x of [-140, -210, -280]) b.flat('asphalt', ID, x, -0.035, 0, 5, 860, '#e4e4e2');
    for (let z = -388; z < 390; z += 40) for (const d of [0, 17]) for (const x of [-153, -170, -190, -223, -240, -260]) if (Math.abs(z + d) < 130 && r() < 0.6) building(b, new T.Matrix4().makeTranslation(x, 0, z + d), 14, 12 + r() * 26, 12, ['office', 'hotel', 'apart'][r() * 3 | 0], r, 1, false); else homes(b, new T.Matrix4().makeTranslation(x, 0, z + d), r, true);
    for (const [z0, z1] of [[-390, -150], [215, 400]]) for (let z = z0; z < z1; z += 18) for (let x = -95; x < 74; x += 17) if (r() < 0.9) homes(b, new T.Matrix4().makeTranslation(x, 0, z), r, Math.abs(z) > 280);
  }
  // --- 区画の生成 ---
  const CH = 200, chunks = new Map();
  const wireMat = new T.LineBasicMaterial({ color: 0x0a0a0b, transparent: true, opacity: 0.75, depthWrite: false });
  function makeChunk(ci) {
    const grp = new T.Group(); grp.userData.own = []; grp.userData.lod = { hi: [], lo: [], fine: [] }; const b = new Batch(), r = rng(ci + 11), s0 = ci * CH, s1 = Math.min(ROUTE_LEN, s0 + CH);
    const inC = s => s >= s0 && s < s1, sT = Math.min(s1, TRACK_END), zn = ci === 0 ? 'downtown' : zoneOf(s0 + 100);
    // 軌道（全区間）
    const beds = [];
    if (s0 < 119) beds.push(['bed', s0, Math.min(s1, 119)]);
    { let p = Math.max(s0, 119); while (p < sT) { const st = isStreet(p); let q = p; while (q < sT && isStreet(q) === st) q = Math.min(sT, q + 10); beds.push([st ? 'bed' : 'ballast', p, q]); p = q; } }
    for (const [m, a, c] of beds) {
      b.ribbon(m, a, c, -3.35, 3.35, m === 'bed' ? 0.015 : 0.06, '#fff', { u: [0, 1], v: m === 'bed' ? 0.16 : 0.18 });
      for (const l of [LANE_LRT_MAIN, LANE_LRT_OPP]) for (const g of [-0.5335, 0.5335]) { const x = l + g, y = m === 'bed' ? 0.03 : 0.2; b.ribbon('paint', a, c, x - 0.085, x + 0.085, y - 0.006, '#34322f'); b.ribbon('rail', a, c, x - 0.036, x + 0.036, y + 0.004); if (m !== 'bed') { b.ribbon('rail', a, c, x - 0.036, x - 0.0361, 0.05, '#fff', { y1: y }); b.ribbon('rail', a, c, x + 0.036, x + 0.0361, y, '#fff', { y1: 0.05 }); } }
    }
    // 架線は線で描き、遠くでも途切れないようにする
    if (s0 < sT) for (const l of [LANE_LRT_MAIN, LANE_LRT_OPP]) { const q = []; for (let s = s0; ; s = Math.min(sT, s + 4)) { const p = sampleRoute(s, l); q.push(new T.Vector3(p.x, p.y + 5.03, p.z)); if (s >= sT) break; } const g = new T.BufferGeometry().setFromPoints(q); grp.add(new T.Line(g, wireMat)); }
    for (let s = Math.max(12, Math.ceil(s0 / 36) * 36); s < sT; s += 36) if (!nearCross(s, 13) && !nearX(s, 1.5) && !(s > 3864 && s < 3924) && !(s > 48 && s < 72)) catenary(b, s, isStreet(s) || s < 119);
    if (s0 < 119) for (const s of [90]) catenary(b, s, true);
    STATIONS.forEach(st => { if (inC(st.sd[0])) station(b, st, grp, r); });
    if (ci === 0) terminus(b, grp, r);

    // 区画を「道路」「陸橋」「専用軌道・高架」に分けて作る
    const typ = s => inOver(s + 5) ? 2 : isStreet(s) ? 1 : 0, segs = [];
    for (let p = Math.max(s0, 119); p < s1;) { const k = typ(p); let q = p; while (q < s1 && typ(q) === k) q = Math.min(s1, (Math.floor(q / 10) + 1) * 10); segs.push([p, q, k]); p = q; }
    for (const [A, Z, k] of segs) if (k) street(A, Z, k === 2); else rural(b, grp, r, A, Z);
    if (isReal(ci) && ci < 25) realTown(b, grp, r, ci); if (ci >= 23) town(b, grp, r, ci);
    landmarks(b, grp, r, inC);
    b.build(grp); worldGroup.add(grp); return grp;

    function street(A, Z, ov) {
      const inS = s => s >= A && s < Z;
      const pavedW = isReal(ci) ? 0 : zn === 'downtown' || zn === 'city' ? 330 : 0;
      if (ov) overpass(b, grp, r, A, Z); else b.ribbon('asphalt', A, Z, -12.25, 12.25, 0, '#fff', { v: 0.15 });
      if (pavedW) for (const k of [-1, 1]) b.ribbon('lot', A, Z, k < 0 ? -pavedW : 15.6, k < 0 ? -15.6 : pavedW, -0.05, '#c9c6be', { world: 1 });
      const gaps = ov ? [[A, Math.min(Z, OVER.c - 14)], [Math.max(A, OVER.c + 14), Z]].filter(g => g[1] > g[0]) : cutRange(A, Z, 8.2);
      for (const [p, q] of gaps) for (const k of [-1, 1]) {
        const L = (x, y) => k < 0 ? [-y, -x] : [x, y];
        for (const [p1, q1] of sideGaps(p, q, k)) {
        b.ribbon('pave', p1, q1, ...L(12.45, 15.8), 0.15, zn === 'industry' ? '#cfcac0' : '#efe4d6', { v: 0.3 });
        b.ribbon('plain', p1, q1, ...L(12.22, 12.45), 0.16, CURB);
        if (k > 0) b.ribbon('plain', p1, q1, 12.21, 12.22, 0, CURB, { y1: 0.16 }); else b.ribbon('plain', p1, q1, -12.22, -12.21, 0.16, CURB, { y1: 0 });
        b.ribbon('paint', p1, q1, ...L(14.0, 14.3), 0.156, YEL); }
        b.ribbon('paint', p, q, ...L(11.85, 12.0), 0.02, WHITE); b.ribbon('paint', p, q, ...(ov ? L(8.15, 8.3) : L(5.5, 5.65)), 0.02, WHITE);
        b.ribbon('plain', p, q, ...L(3.35, 3.5), 0.10, CURB);
        if (k > 0 && q > TRACK_END) { const m = Math.max(p, TRACK_END + 1); b.ribbon('grass', m, q, -3.35, 3.35, 0.09, '#d6f7a4', { world: 1 }); for (let s = Math.ceil(m / 12) * 12 + 6; s < q; s += 12) tree(b, frame(s, 0, 0.1), 0, 0, 5 + r() * 2.5, r, 'zelkova'); }
      }
      for (let s = Math.ceil(A / 10) * 10; s < Z && !ov; s += 10) if (!nearCross(s, 13)) for (const k of [-1, 1]) {
        const M = frame(s, k * 8.75); b.flat('paint', M, 0, 0.02, 0, 5, 0.14, WHITE);
        // 線路と車道の間：植栽帯（停留場の前後以外）
        if (!nearStation(s, 26) && s % 30 !== 0) { const Q = frame(s, k * 4.5); b.box('plain', Q, 0, 0.1, 0, 8, 0.2, 1.5, CURB); b.box('plain', Q, 0, 0.42, 0, 7.6, 0.5, 1.1, ['#4d6b35', '#5a7a3a', '#45632f'][r() * 3 | 0]); }
        else if (!nearStation(s, 20)) { const Q = frame(s, k * 4.5); for (let i = -2; i < 3; i++) b.quad('paint', Q, [[i * 2 - 0.7, 0.02, 0.8], [i * 2 - 0.2, 0.02, 0.8], [i * 2 + 0.7, 0.02, -0.8], [i * 2 + 0.2, 0.02, -0.8]], WHITE, undefined, true); }
      }
      crossings.forEach(c => { if (inS(c)) crossing(b, c, r); });
      if (pavedW) backstreets(b, A, Z, r);
      for (let s = Math.ceil(A / 28) * 28; s < Z; s += 28) for (const k of [-1, 1]) if (!nearCross(s, 12) && !atJn(s, k, 2.5) && !(ov && Math.abs(s - OVER.c) < 17)) {
        if ((s / 28) % 2 === 0) streetLamp(b, s, k); else tree(b, frame(s, k * 13.2, 0.15), 0, 0, (zn === 'downtown' ? 7.5 : 6.5) + r() * 2, r);
        if (!ov && r() < (zn === 'downtown' ? 0.8 : zn === 'city' ? 0.55 : 0.3) && s + 14 < Z && !nearCross(s + 9, 15) && !atJn(s + 9, k, 4)) streetItem(b, frame(s + 9, k * 15.25, 0.16, false, k > 0 ? Math.PI : 0), r);
      }
      // 青い案内標識
      crossings.forEach((c, i) => { const s = c - 48; if (inS(s) && !ov && i % 2 === 0) {
        const M = frame(s, -12.9); b.cyl('metal', M, 0, 3.4, 0, 0.12, 0.15, 6.8, '#c9cccd', 9); b.box('metal', M, 0.1, 6.0, 3, 0.12, 0.12, 6, '#c9cccd', { all: 1 });
        const p = sampleRoute(s, -9.0), h = new T.Object3D(); h.position.set(p.x, p.y + 5.7, p.z); h.rotation.y = p.heading - Math.PI / 2; grp.add(h);
        const own = grp.userData.own.length, sub = new T.Group(); sub.userData.own = grp.userData.own; bigSign(sub, s < OVER.c ? '鬼怒通り  ↑国道4号' : s < 3150 ? '鬼怒通り  ↑平出・芳賀' : s < 12030 ? 'ゆいの杜  ↑芳賀' : '芳賀工業団地  ↑高根沢', 5.4, 1.9, 0, 0, 0, 0, '#0a3f9c', '#fff'); h.add(sub);
      } });
      // 沿道の建物（実データの区間は realTown で作る）
      if (!isReal(ci)) for (const k of [-1, 1]) {
        let s = Math.max(A, A < 200 ? (k < 0 ? 176 : 150) : A) + r() * 2;
        while (s < Z - 6) {
          const kinds = zn === 'city' && k > 0 && s > 1950 && s < 2650 ? ['house', 'house', 'apart', 'house'] : { downtown: ['hotel', 'office', 'apart', 'glass', 'apart', 'hotel'], city: ['apart', 'house', 'office', 'apart', 'house', 'office'], industry: ['factory', 'factory', 'office'], suburb: ['house', 'house', 'office', 'house'] }[zn] || ['house'];
          const kind = kinds[r() * kinds.length | 0];
          let w = kind === 'factory' ? 42 + r() * 40 : kind === 'house' ? 9 + r() * 5 : 13 + r() * 12;
          w = Math.min(w, Z - s - 1); if (w < 7) break;
          const mid = s + w / 2;
          const cx = crossings.find(c => mid + w / 2 > c - 13 && mid - w / 2 < c + 13);
          if (cx) { s = cx + 13.2; continue; }
          const curv = LIMIT_ZONES.some(q => mid > q.s0 - 20 && mid < q.s1 + 20);
          if (ov && Math.abs(mid - OVER.c) < 17 + w / 2) { s = OVER.c + 17.5; if (s < A) s = A; if (mid > OVER.c) s = mid + 4; continue; }
          if (reserved(mid, k, w) || curv) { s += 8; continue; }
          const set = zn === 'industry' ? 34 : zn === 'suburb' ? 11 : 0, d = kind === 'factory' ? 34 : kind === 'house' ? 9 : 14 + r() * 5;
          const h = kind === 'factory' ? 9 + r() * 6 : kind === 'house' ? 6 : zn === 'downtown' ? 19 + r() * 27 : 11 + r() * 20 * (zn === 'city' ? 1 : 0.3);
          const hh = kind === 'house' ? h : Math.round(h / 3.25) * 3.25 + 0.6;
          building(b, frame(mid, k * (16.4 + set + d / 2)), w - (zn === 'downtown' ? 0.8 : 2.4), hh, d, kind, r, -k, kind !== 'factory' && r() < (zn === 'downtown' ? 0.9 : 0.6));
          if (zn === 'downtown' || zn === 'city') { // 裏の列
            const h2 = 7 + r() * (zn === 'downtown' ? 34 : 18) + (zn === 'downtown' ? 8 : 0); building(b, frame(mid, k * (48 + r() * 8)), Math.max(8, w - 3), h2, 13, h2 > 14 ? 'apart' : 'house', r, -k, false);
            if (r() < 0.4) tree(b, frame(mid, k * (37 + r() * 3)), 0, 0, 5 + r() * 3, r);
          } else if (zn === 'suburb') {
            for (let q = 0; q < 7; q++) if (q < 2 || r() < 0.85) building(b, frame(mid, k * (44 + q * 17)), 10, 5.8, 8.5, 'house', r, -k, false);
            if (r() < 0.6) carStatic(b, frame(mid, k * 20, 0, false, Math.PI / 2), ['#d9dcdf', '#22262c', '#9c2a24', '#35506e'][r() * 4 | 0]);
          } else { // 工業団地：生垣と緑地
            for (let q = -w / 2; q < w / 2; q += 9) { tree(b, frame(mid + q, k * (22 + r() * 8)), 0, 0, 6 + r() * 4, r); }
            b.box('plain', frame(mid, k * 17.6), 0, 0.5, 0, w - 1, 1.0, 1.1, '#4a6834');
          }
          s += w + (zn === 'downtown' ? 0.6 : zn === 'suburb' ? 7 : 3);
        }
      }
      if (!isReal(ci) && (zn === 'suburb' || zn === 'industry')) { // 電柱と電線
        for (let s = Math.ceil(A / 40) * 40; s < Z; s += 40) { const M = frame(s, 15.4); b.cyl('plain', M, 0, 5, 0, 0.13, 0.19, 10, '#a09c94', 8); b.box('metal', M, 0, 9.3, 0, 0.1, 0.1, 1.8, '#6d6f71', { all: 1 }); b.cyl('metal', M, 0.35, 7.6, 0, 0.26, 0.26, 0.8, '#a9adb0', 9); }
        for (const l of [14.6, 15.4, 16.2]) { b.ribbon('metal', A, Z, l - 0.015, l + 0.015, 9.4, '#1c1c1c', { v: 1 }); b.ribbon('metal', A, Z, l - 0.015, l + 0.015, 9.39, '#1c1c1c', { flip: 1 }); }
      }
      if (isReal(ci) || (zn !== 'downtown' && zn !== 'city')) b.ribbon('grass', A, Z, ci > 24 ? -620 : -170, ci > 24 ? 620 : 170, ci > 24 ? -0.13 : -0.09, '#fff', { world: 1, v: 0.1, ground: 1 });
    }
  }

  // 峰立体：擁壁つきの取付部と、国道4号をまたぐ桁
  const OPEN = [OVER.c - 28, OVER.c + 28];
  function overpass(b, grp, r, A, Z) {
    b.ribbon('asphalt', A, Z, -7.42, 7.42, 0, '#fff', { v: 0.15 });
    for (const k of [-1, 1]) {
      const L = (x, y) => k < 0 ? [-y, -x] : [x, y];
      b.ribbon('asphalt', A, Z, ...L(7.7, 12.25), 0, '#fff', { v: 0.15 });
      b.ribbon('paint', A, Z, ...L(3.72, 3.87), 0.02, WHITE); b.ribbon('paint', A, Z, ...L(6.95, 7.1), 0.02, WHITE);
      for (let s = A; s < Z; s += 5) { // 高欄と側壁
        const e = s + 5, p = sampleRoute(s), q = sampleRoute(e), at = (P, l, y) => [P.x + P.nx * l * k, y, P.z + P.nz * l * k];
        const y0 = railY(s), y1 = railY(e), open = s >= OPEN[0] - 1 && s < OPEN[1] - 1, h = 0.95, f = (...v) => k > 0 ? v : v.reverse();
        const lo = open ? [y0 - 1.5, y1 - 1.5] : [-0.1, -0.1];
        b.quad('plain', null, f(at(p, 7.68, lo[0]), at(q, 7.68, lo[1]), at(q, 7.68, y1 + h), at(p, 7.68, y0 + h)), s % 10 ? '#c6c2b8' : '#beb9ae');
        b.quad('plain', null, f(at(q, 7.4, y1 - 0.1), at(p, 7.4, y0 - 0.1), at(p, 7.4, y0 + h), at(q, 7.4, y1 + h)), '#d5d2c9');
        b.quad('plain', null, f(at(p, 7.68, y0 + h), at(q, 7.68, y1 + h), at(q, 7.4, y1 + h), at(p, 7.4, y0 + h)), '#dedbd3');
        const M = frame(s + 2.5, k * 7.44); b.box('metal', M, 0, 1.35, 0, 5.02, 0.07, 0.07, '#8d9598', { all: 1 }); b.box('metal', M, 0, 1.12, 0, 0.07, 0.4, 0.07, '#8d9598');
      }
    }
    if (OVER.c >= A && OVER.c < Z) {
      const M = frame(OVER.c, 0, 0, true), H = railY(OVER.c);
      for (const z of [-5.6, -2, 2, 5.6]) b.box('metal', M, 0, H - 0.95, z, 56, 1.3, 0.5, '#6f8f86', { all: 1 }); // 鋼桁
      b.box('plain', M, 0, H - 0.22, 0, 56.4, 0.24, 14.7, '#b9b5ab', { all: 1 });
      for (const x of [-28, 28]) b.box('plain', M, x + Math.sign(x) * 0.6, H / 2 - 0.9, 0, 1.2, H - 1.6, 15.2, '#bfbbb0');
      for (const x of [-15, 15]) { b.box('plain', M, x, H - 2.1, 0, 1.3, 0.9, 13, '#c2beb4', { all: 1 }); for (const z of [-4.4, 4.4]) b.cyl('plain', M, x, (H - 2.4) / 2, z, 0.6, 0.6, H - 2.4, '#b8b4a9', 12); }
      // 国道4号（片側2車線＋中央分離帯）と峰町交差点
      b.flat('asphalt', M, 0, 0.012, 0, 23.6, 560, '#f0f0ee'); b.flat('lot', M, 0, -0.06, 0, 190, 560, '#c9c6be');
      for (const k of [-1, 1]) {
        b.box('plain', M, 0, 0.12, k * 150, 1.6, 0.26, 256, CURB); b.box('plain', M, 0, 0.4, k * 150, 1.0, 0.5, 254, '#4d6b35');
        for (const e of [-1, 1]) { b.flat('paint', M, e * 11.2, 0.03, k * 150, 0.15, 262, WHITE); b.flat('pave', M, e * 13.6, 0.1, k * 148, 3.4, 262, '#e6dccf'); }
        for (let z = 22; z < 276; z += 10) for (const e of [-1, 1]) b.flat('paint', M, e * 5.9, 0.03, k * z, 0.15, 5, WHITE);
        b.flat('paint', M, k * 5.9, 0.035, -k * 18.4, 10.4, 0.45, WHITE);
        for (let x = -10.8; x <= 10.8; x += 1.2) b.flat('paint', M, x, 0.035, k * 14.6, 0.6, 3.2, WHITE);
        for (let z = 8.2; z < 12; z += 1.1) for (const e of [-1, 1]) b.flat('paint', M, e * 13.4, 0.035, k * z, 2.8, 0.55, WHITE);
        for (let i = 0; i < 8; i++) for (const e of [-1, 1]) if (i > 1) { // 国道沿いの店舗・ビル
          const kind = ['office', 'house', 'apart', 'office', 'house'][r() * 5 | 0], h = kind === 'house' ? 6 : 10 + (r() * 5 | 0) * 3.25;
          building(b, M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(e * 26, 0, k * (28 + i * 27))), 18 + r() * 5, h, 14, kind, r, e < 0 ? 1 : -1, r() < 0.7);
        }
        for (let z = 40; z < 270; z += 32) for (const e of [-1, 1]) tree(b, M, e * 13.6, k * z, 5 + r() * 2, r);
      }
      const g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(M); grp.add(g);
      // 桁の側面の道路名、国道の案内標識
      bigSign(g, '峰立体  国道4号', 9, 0.8, 0, H - 0.55, 7.9, 0, '#0a3f9c', '#fff'); bigSign(g, '峰立体  国道4号', 9, 0.8, 0, H - 0.55, -7.9, Math.PI, '#0a3f9c', '#fff');
    }
    for (const [s, k] of [[1085, -1], [1275, 1]]) if (s >= A && s < Z) { // 橋上の案内
      const g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(frame(s, k * 7.9)); grp.add(g);
      const gb = new Batch(), y = railY(s); gb.cyl('metal', null, 0, (y + 4.6) / 2, 0, 0.09, 0.12, y + 4.6, '#c9cccd', 8); gb.build(g);
      bigSign(g, k < 0 ? '下 国道4号  日光・小山' : '下 国道4号  日光・小山', 4.4, 1.2, 0, y + 4.0, k * 0.9, -k * -Math.PI / 2 * 1, '#0a3f9c', '#fff');
    }
  }
  // 高架の下をくぐる一般道
  const FUMI = REAL.X.map(x => x[0]).filter((s, i, a) => s > 3950 && s < 4540 && a.indexOf(s) === i); // 平石の道路との平面交差

  const DEPOT = [3500, 3900], BRIDGE = [4800, 5620], RIVER = [4960, 5460];
  function reserved(s, k, w = 0) { const h = w / 2; return LAND.some(l => l.k === k && s + h > l.a && s - h < l.b); }
  const LAND = [{ k: -1, a: 9040, b: 9190 }, { k: 1, a: 13760, b: 13960 }, { k: -1, a: 13800, b: 13960 }, { k: 1, a: 14420, b: 14560 }];

  function rural(b, grp, r, A, Z) {
    // 路盤・高架の桁と橋脚
    for (let s = A; s < Z; s += 10) {
      const e = Math.min(Z, s + 10), y = deckY((s + e) / 2);
      if (y > 0.25) {
        for (const k of [-1, 1]) { b.ribbon('plain', s, e, k * 4.15 - 0.12, k * 4.15 + 0.12, 1.0, '#d8d6cf'); if (k > 0) { b.ribbon('plain', s, e, 4.03, 4.04, -0.1, '#d3d1ca', { y1: 1.0 }); b.ribbon('plain', s, e, 4.27, 4.28, 1.0, '#c9c7c0', { y1: -1.3 }); } else { b.ribbon('plain', s, e, -4.04, -4.03, 1.0, '#d3d1ca', { y1: -0.1 }); b.ribbon('plain', s, e, -4.28, -4.27, -1.3, '#c9c7c0', { y1: 1.0 }); } }
        b.ribbon('lot', s, e, -4.2, 4.2, -0.02, '#cfccc4'); if (y > 3.2) b.ribbon('plain', s, e, 4.28, -4.28, -1.28, '#aeaca5', { under: 1 });
        if (y < 3.2) for (const k of [-1, 1]) { const M = frame((s + e) / 2, k * 4.2, 0, true); b.box('plain', M, 0, y / 2 - 0.4, 0, e - s + 0.1, y, 0.3, '#bdbab2'); }
      } else b.ribbon('lot', s, e, -5.5, 5.5, 0.0, '#b9b2a2', { v: 0.2 });
    }
    for (let s = Math.ceil(A / 28) * 28; s < Z; s += 28) { const y = deckY(s); if (y >= 3.2 && Math.abs(s - 3337) > 17 && Math.abs(s - 3441) > 5 && !nearX(s, 3)) { const M = frame(s, 0, 0, true); b.box('plain', M, 0, y - 1.7, 0, 2.2, 1.0, 7.4, '#c4c1b9', { all: 1 }); b.box('plain', M, 0, (y - 2) / 2, 0, 1.8, y - 2, 3.4, '#bab7af'); } }
    // 鬼怒川：広い河原と二筋の流れ、堤防
    const mid = (RIVER[0] + RIVER[1]) / 2;
    if (mid >= A && mid < Z) {
      const M = frame(mid, 0, 0, true);
      b.flat('lot', M, 0, -0.06, 0, 520, 1500, '#d6cfbd', 0.05); b.flat('water', M, -70, 0.0, 0, 120, 1500, '#fff', 0.03); b.flat('water', M, 120, 0.0, 0, 46, 1500, '#fff', 0.03);
      for (const x of [-190, 20, 80, 190]) b.flat('grass', M, x, -0.02, 0, x === 20 || x === 80 ? 26 : 90, 1500, '#dfe6b4', 0.08);
      for (const e of [-1, 1]) for (const z of [-1, 1]) { const x = e * 285, zz = z * 390; b.quad('grass', M, [[x - 20, 0, zz + 380], [x - 5, 5, zz + 380], [x - 5, 5, zz - 380], [x - 20, 0, zz - 380]], '#e8f2c0', [[0, 0], [2, 0], [2, 80], [0, 80]]); b.flat('lot', M, x, 5, zz, 10, 760, '#cbc5b6'); b.quad('grass', M, [[x + 5, 5, zz + 380], [x + 20, 0, zz + 380], [x + 20, 0, zz - 380], [x + 5, 5, zz - 380]], '#e8f2c0', [[0, 0], [2, 0], [2, 80], [0, 80]]); }
      b.woods = true; for (let i = 0; i < 60; i++) tree(b, M, (r() < 0.5 ? -1 : 1) * (165 + r() * 80), (r() < 0.5 ? -1 : 1) * (16 + r() * 200), 3 + r() * 4, r); b.woods = false;
    }
    { const g = A >= 5800 ? 620 : 330; b.ribbon('grass', A, Z, -g, g, -0.16, '#fff', { world: 1, v: 0.1, ground: 1 }); }
    for (const [p, q] of [[A, Z]]) for (const k of [-1, 1]) for (let s = p; s < q; s += 4) if (deckY(s) < 0.2 && !nearStation(s, 22) && !nearX(s + 2, 4) && !FUMI.some(u => Math.abs(u - s - 2) < 7)) { const M = frame(s, k * 5.6); b.box('metal', M, 0, 0.6, 0, 0.06, 1.2, 0.06, '#9ea2a4'); b.box('metal', M, 2, 1.15, 0, 4, 0.04, 0.04, '#9ea2a4', { all: 1 }); b.box('metal', M, 2, 0.6, 0, 4, 0.04, 0.04, '#9ea2a4', { all: 1 }); }
  }

  // --- 沿線のランドマーク ---
  function landmarks(b, grp, r, inC) {
    const at = (s, lat, f) => { if (inC(s)) { const M = frame(s, lat), g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(M); grp.add(g); f(M, g); } };
    // 駅東公園：停留場の北200m。EF57形電気機関車の静態保存
    at(1010, -170, (M, g) => {
      b.flat('grass', M, 0, 0.0, 0, 130, 100, '#d6f7a4', 0.1); b.flat('pave', M, 0, 0.02, 0, 122, 4, '#f0e8dc', 0.25); b.flat('pave', M, 0, 0.025, 0, 26, 26, '#f0e8dc', 0.25); b.flat('water', M, 34, 0.03, 24, 26, 16, '#fff', 0.05);
      for (let i = 0; i < 34; i++) { const x = -60 + r() * 120, z = -46 + r() * 92; if (Math.abs(z) > 5 && Math.hypot(x, z) > 16 && !(x > 18 && x < 50 && z > 13)) tree(b, M, x, z, 7 + r() * 5, r); }
      b.box('plain', M, 0, 1.0, 7, 19, 0.7, 2.6, '#1c1b1a', { all: 1 }); b.box('gloss', M, 0, 2.6, 7, 15, 2.5, 2.8, '#5b2c1c', { all: 1 }); b.box('plain', M, 0, 4.0, 7, 15.4, 0.35, 2.5, '#3a3735', { all: 1 }); for (let i = 0; i < 7; i++) for (const k of [-1, 1]) { b.box('plain', M, -6 + i * 2, 3.1, 7 + k * 1.41, 1.0, 0.7, 0.03, '#20272c', { all: 1 }); b.cyl('metal', M, -7.5 + i * 2.5, 0.65, 7 + k * 0.6, 0.62, 0.62, 0.16, '#2a2a2a', 14, [Math.PI / 2, 0, 0]); }
    });
  }

  // 終点の先は草地で受ける地面。列車に追従し、模様は世界座標に固定
  const groundTex = texGrass.clone(); groundTex.needsUpdate = true; groundTex.repeat.set(300, 300);
  const ground = addMesh(new T.PlaneGeometry(3000, 3000), new T.MeshStandardMaterial({ map: groundTex, color: col('#eef2df'), roughness: 1 }), 0, -0.34, 0, worldGroup, false);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = false;

  let VIEW = 900; // 軽い画質では遠くの区画を作らない
  function updateChunks(s, budget) {
    const a = Math.max(0, Math.floor((s - VIEW) / CH)), z = Math.min(Math.floor((ROUTE_LEN - 1) / CH), Math.floor((s + VIEW) / CH));
    for (const [i, g] of chunks) if (i < a - 1 || i > z + 1) { g.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry) o.geometry.dispose(); }); g.userData.own.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); worldGroup.remove(g); chunks.delete(i); }
    const c = Math.floor(s / CH);
    for (let d = 0; d <= z - a + 1 && budget > 0; d++) for (const i of d ? [c + d, c - d] : [c]) if (i >= a && i <= z && !chunks.has(i) && budget > 0) { chunks.set(i, makeChunk(i)); budget--; }
    signals.forEach(g => { g.group.visible = Math.abs(g.s - s) < VIEW; });
    // 街路樹：近くの区画だけ葉の多い形で描く
    const near = { high: 130, mid: 40, low: -1 }[Q.tier], fine = { high: 330, mid: 210, low: 130 }[Q.tier];
    for (const [i, g] of chunks) {
      const L = g.userData.lod, d = Math.max(0, i * CH - s, s - (i + 1) * CH), hi = d < near, f = d < fine;
      if (L.on !== hi) { L.on = hi; L.hi.forEach(m => { m.visible = hi; }); L.lo.forEach(m => { m.visible = !hi; }); }
      if (L.f !== f) { L.f = f; L.fine.forEach(m => { m.visible = f; }); }
    }
  }

  // --- 走行する車と歩行者 ---
  const trafficCars = [], peds = [];
  const CARC = ['#eceeee', '#1b1f25', '#a8adb1', '#8d2320', '#23456f', '#e8e3d3', '#4d5b52'];
  for (let i = 0; i < 18; i++) {
    let g = new T.Group(); const b = new Batch(), bus = i === 5 || i === 12, truck = i === 8, kind = CARK[i % 7], wheels = [], D = CARS[kind], L = bus ? 5.3 : truck ? 3.4 : D.L;
    const fl = FLEET && !truck; if (fl) g = FLEET.add(bus ? 'Bus' : 'Car_' + kind, bus ? (i === 5 ? '#1f7a4a' : '#c23a2c') : CARCOL[(i * 5) % 12], scene); else if (bus) busInto(b, ID, 0, i === 5 ? ['#f4f2ec', '#1f7a4a'] : ['#f6f3e6', '#c23a2c']); else if (truck) truckInto(b, ID, '#e9ebeb', 3.6); else carInto(b, ID, CARCOL[(i * 5) % 12], kind, 0, false);
    if (!truck && !fl) for (const x of bus ? [3.1, -2.9] : [D.wb, -D.wb]) for (const z of [-1, 1]) { const w = new T.Group(), wb = new Batch(), q = bus ? 0.48 : D.r; wheelInto(wb, ID, 0, 0, q, bus ? 1 : 0); wb.g.plain && 0; wb.build(w); w.position.set(x, q, z * (bus ? 1.14 : D.W - 0.1)); w.children.forEach(m => m.geometry.translate(0, -q, 0)); g.add(w); wheels.push(w); }
    if (!fl) { b.build(g); scene.add(g); }
    g.rotation.order = 'YZX';
    const dir = i % 2 ? 1 : -1; trafficCars.push({ mesh: g, wheels, dir, lat: -dir * LANES[(i >> 1) % 2], s: 200 + i * 44, max: 10.5 + (i % 4) * 1.1, v: 9, L });
  }
  for (let i = 0; i < 26; i++) { const w = walker(i), r = rng(i + 900); scene.add(w.mesh); peds.push(Object.assign(w, { k: i % 2 ? 1 : -1, off: r() * 1.2 - 0.7, s: 140 + i * 15, dir: r() < 0.5 ? 1 : -1, speed: (1.05 + r() * 0.5) * (0.75 + 0.25 * w.h), phase: i * 2.1 })); }


  // =========================================================================
  // 6b. 陽東キャンパス〜平石中央小学校〜鬼怒川手前：実際の線形・道路・建物の形
  //     地図データ © OpenStreetMap contributors / Overture Maps Foundation (ODbL)
  // =========================================================================
  await BOOT.step(0.64, '地図データを読み解いています');
  const RO = (() => { const p = sampleRoute(4230); return [p.x - REAL.at[0], p.z - REAL.at[1]]; })();
  const RM = new T.Matrix4().makeTranslation(RO[0], 0, RO[1]); // 実測座標(東=+x 南=+z, m)→世界座標
  const isReal = ci => ci >= 14;
  const unpack = (a, i = 0) => { const o = []; for (; i < a.length; i += 2) o.push([a[i] / 10, a[i + 1] / 10]); return o; };
  const areaOf = P => P.reduce((t, a, i) => { const q = P[(i + 1) % P.length]; return t + a[0] * q[1] - q[0] * a[1]; }, 0) / 2;
  const orient = P => areaOf(P) > 0 ? P.slice().reverse() : P;
  const inPoly = (P, x, y) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r; };
  function cap(b, m, P, y, hex, uv = 0) {
    P = orient(P); const V = P.map(p => new T.Vector2(p[0], p[1]));
    T.ShapeUtils.triangulateShape(V, []).forEach(t => { let q = t.map(i => P[i]); if (areaOf(q) > 0) q = [q[0], q[2], q[1]]; const pts = [q[0], q[1], q[2], q[2]]; b.quad(m, RM, pts.map(p => [p[0], y, p[1]]), hex, pts.map(p => [p[0] * uv, p[1] * uv]), true); });
  }
  const outer = (P, f) => { P = orient(P); P.forEach((a, i) => { const q = P[(i + 1) % P.length], L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L > 0.05) f(a, q, L, [(q[0] - a[0]) / L, (q[1] - a[1]) / L]); }); };
  function extrude(b, m, P, y0, h, hex, top = '#a5a49f', uv = 1 / 13) {
    outer(P, (a, q, L) => { const u = Math.max(0.25, Math.round(L * uv * 4) / 4), v = (h - y0) * uv; b.quad(m, RM, [[a[0], y0, a[1]], [q[0], y0, q[1]], [q[0], h, q[1]], [a[0], h, a[1]]], hex, [[0, 0], [u, 0], [u, v], [0, v]]); });
    if (top) cap(b, 'plain', P, h, top);
  }
  // 壁面に沿って部材を並べる：aからqへ距離d、外へo
  const onWall = (a, u, d, o, y) => [a[0] + u[0] * d - u[1] * o, y, a[1] + u[1] * d + u[0] * o];
  function panel(b, m, a, u, d, w, y, h, o, hex) { b.quad(m, RM, [onWall(a, u, d - w / 2, o, y), onWall(a, u, d + w / 2, o, y), onWall(a, u, d + w / 2, o, y + h), onWall(a, u, d - w / 2, o, y + h)], hex); }
  const wallSign = (grp, text, w, h, a, u, d, y, bg, fg) => { const g = new T.Group(), p = onWall(a, u, d, 0.12, y); g.userData.own = grp.userData.own; g.applyMatrix4(RM); grp.add(g); bigSign(g, text, w, h, p[0], y, p[2], -Math.atan2(u[1], u[0]), bg, fg); };
  // 折れ線の帯（道路・側溝・レール）
  function strip(b, m, P, off, w, y, hex, uv = 0.15) {
    const n = P.length, N = P.map((p, i) => { const a = P[Math.max(0, i - 1)], q = P[Math.min(n - 1, i + 1)], L = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1; return [-(q[1] - a[1]) / L, (q[0] - a[0]) / L]; }), Y = typeof y === 'function' ? y : () => y;
    for (let i = 0; i < n - 1; i++) {
      const p = P[i], q = P[i + 1], e = (r, k, s) => [r[0] + N[k][0] * (off + s * w / 2), Y(r), r[1] + N[k][1] * (off + s * w / 2)];
      const v = [e(p, i, 1), e(q, i + 1, 1), e(q, i + 1, -1), e(p, i, -1)]; b.quad(m, RM, v, hex, v.map(c => [c[0] * uv, c[2] * uv]), true);
    }
  }
  const fine = (P, st) => { const o = [P[0]]; for (let i = 0; i < P.length - 1; i++) { const n = Math.max(1, Math.ceil(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) / st)); for (let k = 1; k <= n; k++) o.push([P[i][0] + (P[i + 1][0] - P[i][0]) * k / n, P[i][1] + (P[i + 1][1] - P[i][1]) * k / n]); } return o; };

  // 新4号国道：線路と鬼怒通りの上を越える盛土と橋
  const BPH = 6.9, hwY = (z, link) => z > 40 ? BPH * (1 - smooth(clamp((z - 40) / 180, 0, 1))) : link ? BPH * (1 - smooth(clamp((-z - 30) / 110, 0, 1))) : BPH;
  const bypass = { s: 3896, z: 5 };
  function route4bypass(b, grp) {
    REAL.T.forEach(a => {
      const link = a[0], W = link ? 5.5 : 8.8, P = fine(unpack(a, 1), 5).filter(p => Math.abs(p[1]) < 420); if (P.length < 2) return;
      const Y = p => hwY(p[1], link) + (link ? 0.0 : 0.012);
      strip(b, 'asphalt', P, 0, W, Y, '#f0f0ee'); for (const k of [-1, 1]) strip(b, 'paint', P, k * (W / 2 - 0.6), 0.15, p => Y(p) + 0.02, WHITE);
      if (!link) for (let i = 0; i + 1 < P.length; i += 2) strip(b, 'paint', [P[i], P[i + 1]], 0, 0.15, p => Y(p) + 0.02, WHITE);
      for (let i = 0; i < P.length - 1; i++) {
        const p = P[i], q = P[i + 1], mz = (p[1] + q[1]) / 2, y0 = Y(p), y1 = Y(q); if (y0 < 0.15 && y1 < 0.15) continue;
        const open = Math.abs(mz - bypass.z) < 10 || (!link && mz > -238 && mz < -196), L = Math.hypot(q[0] - p[0], q[1] - p[1]), u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
        for (const k of [-1, 1]) {
          const at = (r, o, y) => [r[0] - u[1] * k * o, y, r[1] + u[0] * k * o], f = v => k > 0 ? v : v.reverse(), w = W / 2;
          if (open) b.quad('plain', RM, f([at(q, w, y1 - 1.3), at(p, w, y0 - 1.3), at(p, w, y0), at(q, w, y1)].reverse()), '#c4c1b8');
          else b.quad('grass', RM, f([at(p, w + y0 * 0.6, -0.1), at(q, w + y1 * 0.6, -0.1), at(q, w, y1), at(p, w, y0)]), '#e8f2c0', [[0, 0], [1, 0], [1, 1], [0, 1]], true);
          if (y0 > 1) { b.quad('plain', RM, [at(p, w, y0), at(q, w, y1), at(q, w, y1 + 0.95), at(p, w, y0 + 0.95)], '#dcdad3'); b.quad('plain', RM, [at(q, w - 0.02, y1), at(p, w - 0.02, y0), at(p, w - 0.02, y0 + 0.95), at(q, w - 0.02, y1 + 0.95)], '#cfccc4'); }
        }
        if (open) { const v = [[1, p, y0], [-1, p, y0], [-1, q, y1], [1, q, y1]].map(([s, r, y]) => [r[0] - u[1] * s * W / 2, y - 1.3, r[1] + u[0] * s * W / 2]); b.quad('plain', RM, v, '#9f9c94'); b.quad('plain', RM, v.slice().reverse(), '#9f9c94'); }
      }
    });
    // 橋台：線路側（幅20m）と鬼怒通り側
    for (const k of [-1, 1]) b.box('plain', RM, 92, BPH / 2 - 0.75, bypass.z + k * 10.2, 54, BPH - 1.4, 0.9, '#c7c4bb');
    for (const z of [-196, -238]) b.box('plain', RM, 119, BPH / 2 - 0.75, z, 34, BPH - 1.4, 0.9, '#c7c4bb');
    for (const x of [107, 113, 119, 125, 131]) b.cyl('plain', RM, x - (x - 119) * 0.1, (BPH - 1.3) / 2, -217, 0.55, 0.55, BPH - 1.3, '#bcb9b0', 12);
    const g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(RM); grp.add(g);
    bigSign(g, '新4号国道', 5, 0.85, 72.3, BPH - 0.62, bypass.z, -Math.PI / 2, '#0a3f9c', '#fff'); bigSign(g, '新4号国道', 5, 0.85, 112.6, BPH - 0.62, bypass.z, Math.PI / 2, '#0a3f9c', '#fff');
  }

  // 平石中央小学校：校舎・体育館・敷地の形と位置は地図データどおり
  const SCHOOL = unpack(REAL.SCH), SCH_MAIN = [], SCH_GYM = [];
  REAL.B = REAL.B.filter(a => { const P = unpack(a, 2), n = P.length, x = P.reduce((t, p) => t + p[0], 0) / n, z = P.reduce((t, p) => t + p[1], 0) / n, A = Math.abs(areaOf(P)); if (x > 455 && x < 575 && z > 38 && z < 100 && A > 400) { (n > 6 ? SCH_MAIN : SCH_GYM).push(...P); return false; } return !(inPoly(SCHOOL, x, z) && A < 20); });
  function school(b, grp, r) {
    const F = 3.65, H = F * 3 + 0.5, wall = '#f1e9d8', band = '#c98f62', glass = '#31434f';
    cap(b, 'lot', SCHOOL, -0.01, '#e6cfa2', 0.12);
    // 校舎 3階建て
    extrude(b, 'plain', SCH_MAIN, 0, H, wall, '#a9a69d');
    outer(SCH_MAIN, (a, q, L, u) => {
      panel(b, 'plain', a, u, L / 2, L + 0.1, H - 0.05, 0.95, 0.06, wall); b.quad('plain', RM, [onWall(a, u, L, -0.2, H), onWall(a, u, 0, -0.2, H), onWall(a, u, 0, -0.2, H + 0.9), onWall(a, u, L, -0.2, H + 0.9)], '#dcd4c3');
      b.quad('plain', RM, [onWall(a, u, 0, 0.08, H + 0.9), onWall(a, u, L, 0.08, H + 0.9), onWall(a, u, L, -0.2, H + 0.9), onWall(a, u, 0, -0.2, H + 0.9)], '#e8e2d5', undefined, true);
      for (let f = 0; f < 3; f++) {
        panel(b, 'plain', a, u, L / 2, L + 0.06, f * F + 0.25, 0.55, 0.05, f ? band : '#b9b2a4');
        if (L < 2.4) { panel(b, 'gloss', a, u, L / 2, L * 0.86, f * F + 1.15, 1.95, 0.05, glass); continue; }
        const n = Math.max(1, Math.round(L / 3.9)), w = L / n;
        for (let i = 0; i < n; i++) { const d = (i + 0.5) * w, W = w - 0.9; panel(b, 'plain', a, u, d, W + 0.2, f * F + 1.05, 2.15, 0.05, '#fbfaf5'); for (let j = 0; j < 4; j++) panel(b, 'gloss', a, u, d + (j - 1.5) * W / 4, W / 4 - 0.07, f * F + 1.15, 1.95, 0.07, r() < 0.2 ? '#cfd6d2' : glass); }
      }
    });
    // 南東の円筒部と屋上
    b.cyl('plain', RM, 527, (H + 2.4) / 2, 68.4, 5.75, 5.75, H + 2.4, wall, 28); b.cyl('plain', RM, 527, H + 2.5, 68.4, 6.05, 6.05, 0.35, band, 28);
    for (let i = 0; i < 12; i++) { const t = -0.35 + i * 0.35, Q = new T.Matrix4().makeRotationY(-t).setPosition(527 + Math.cos(t) * 5.78, 0, 68.4 + Math.sin(t) * 5.78).premultiply(RM); for (let f = 0; f < 3; f++) b.box('gloss', Q, 0, f * F + 2.1, 0, 0.06, 1.95, 1.5, glass); }
    b.box('plain', RM, 490, H + 1.4, 60, 6, 2.8, 5, '#e7dfce'); b.cyl('plain', RM, 510, H + 1.1, 59, 1.2, 1.2, 2, '#dfe3e4', 14);
    // 正面(北)の校名、校庭側(南)の時計
    { const a = [517.9, 52.6], u = [-0.99, -0.143]; wallSign(grp, '平石中央小学校', 11, 1.5, a, u, 8.7, H - 0.55, '#f1e9d8', '#2b2a27'); }
    { const a = [481.4, 63.2], u = [0.99, 0.141], g = new T.Group(); void g; const S = [-u[0], -u[1]], p = onWall([521.5, 68.9], S, 20, 0, 0), sgn = -1; const c = [p[0] - sgn * 0 , p[2]]; const Q = new T.Matrix4().makeRotationY(-Math.atan2(u[1], u[0])).setPosition(c[0] - u[1] * 0.18, H + 0.1, c[1] + u[0] * 0.18).premultiply(RM);
      b.cyl('plain', Q, 0, 0, 0, 1.15, 1.15, 0.16, '#3a3d40', 26, [Math.PI / 2, 0, 0]); b.cyl('plain', Q, 0, 0, 0.05, 1.02, 1.02, 0.16, '#ffffff', 26, [Math.PI / 2, 0, 0]); for (let i = 0; i < 12; i++) b.box('plain', Q, Math.sin(i * Math.PI / 6) * 0.86, Math.cos(i * Math.PI / 6) * 0.86, 0.14, 0.07, 0.07, 0.02, '#222', { all: 1 }); b.box('plain', Q, 0, 0.32, 0.15, 0.07, 0.72, 0.02, '#111', { all: 1 }); b.box('plain', Q, -0.2, 0.1, 0.15, 0.5, 0.09, 0.02, '#111', { all: 1 }); void a; }
    // 昇降口
    { const Q = new T.Matrix4().makeRotationY(-0.141).setPosition(500, 0, 67.6).premultiply(RM); b.box('plain', Q, 0, 3.2, 1.3, 9, 0.25, 3.4, '#e0d8c6', { all: 1 }); for (const x of [-4.2, 4.2]) b.box('plain', Q, x, 1.6, 2.7, 0.3, 3.2, 0.3, '#e0d8c6'); b.box('glass', Q, 0, 1.4, -0.45, 7.6, 2.7, 0.3, '#fff', { uvs: 1 / 13 }); b.box('metal', Q, 0, 0.45, 11, 2.4, 0.9, 1.5, '#a8adb0'); }
    // 体育館：かまぼこ屋根
    extrude(b, 'plain', SCH_GYM, 0, 7.4, '#efe7d6', null); outer(SCH_GYM, (a, q, L, u) => { panel(b, 'plain', a, u, L / 2, L, 0.1, 1.1, 0.05, '#b9b2a4'); const n = Math.round(L / 3.6); for (let i = 0; i < n; i++) panel(b, 'gloss', a, u, (i + 0.5) * L / n, L / n - 1, 4.4, 1.6, 0.06, glass); });
    { const P = orient(SCH_GYM), E = P.map((p, i) => [Math.hypot(p[0] - P[(i + 1) % 4][0], p[1] - P[(i + 1) % 4][1]), i]).sort((x, y) => y[0] - x[0])[0][1], A = P[E], B = P[(E + 1) % 4], C = P[(E + 2) % 4], D = P[(E + 3) % 4], n = 12;
      const g = (t, X, Y) => [X[0] + (Y[0] - X[0]) * t, 7.4 + Math.sin(Math.PI * t) * 3.4, X[1] + (Y[1] - X[1]) * t];
      for (let i = 0; i < n; i++) { const p = g(i / n, A, D), q = g(i / n, B, C), s = g((i + 1) / n, B, C), t = g((i + 1) / n, A, D); b.quad('metal', RM, [p, q, s, t], i % 2 ? '#7f9aa6' : '#86a1ac'); b.quad('plain', RM, [q, [q[0], 7.4, q[2]], [s[0], 7.4, s[2]], s], '#efe7d6'); b.quad('plain', RM, [t, [t[0], 7.4, t[2]], [p[0], 7.4, p[2]], p], '#efe7d6'); } }
    // 校庭：トラック、ゴール、遊具、プール
    for (const [rx, rz] of [[17, 25], [20.5, 28.5]]) for (let i = 0; i < 56; i++) { const f = t => [506 + Math.cos(t) * rx * 1.0 + Math.sin(t) * 3, 103 + Math.sin(t) * rz]; strip(b, 'paint', [f(i * Math.PI / 28), f((i + 1) * Math.PI / 28)], 0, 0.1, 0.02, WHITE); }
    for (const [x, z, k] of [[508, 80, 1], [503, 126, -1]]) { for (const e of [-1.5, 1.5]) b.box('metal', RM, x + e, 1, z, 0.08, 2, 0.08, '#fff', { all: 1 }); b.box('metal', RM, x, 2, z, 3.08, 0.08, 0.08, '#fff', { all: 1 }); b.box('metal', RM, x, 0.05, z - k, 3, 0.05, 0.05, '#fff', { all: 1 }); }
    for (let i = 0; i < 6; i++) { b.box('metal', RM, 478 + i * 1.8, 0.6 + (i >> 1) * 0.15, 140, 0.07, 1.2 + (i >> 1) * 0.3, 0.07, '#5a7fb0', { all: 1 }); if (i < 5) b.box('metal', RM, 478.9 + i * 1.8, 1.15 + (i >> 1) * 0.3, 140, 1.8, 0.05, 0.05, '#c6cbd0', { all: 1 }); } // 鉄棒
    for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) { b.box('metal', RM, 479 + x * 0.75, 1.1, 128 + z * 0.75, 0.05, 2.2, 0.05, ['#d9483b', '#e8b22b', '#3b78c2'][(x + z) % 3], { all: 1 }); if (x < 3) b.box('metal', RM, 480.5, 0.55 + x * 0.75, 128 + z * 0.75, 3, 0.05, 0.05, '#e8b22b', { all: 1 }); if (z < 3) b.box('metal', RM, 479 + x * 0.75, 0.55 + z * 0.75, 129.5, 0.05, 0.05, 3, '#3b78c2', { all: 1 }); } // ジャングルジム
    { b.box('metal', RM, 480, 2.3, 116, 0.09, 0.09, 6.4, '#3b78c2', { all: 1 }); for (const z of [112.9, 119.1]) for (const e of [-0.9, 0.9]) b.cyl('metal', RM, 480 + e / 2, 1.15, z, 0.045, 0.045, 2.45, '#3b78c2', 6, [0, 0, e * 0.4]); for (const z of [114, 115.4, 116.8, 118.2]) { for (const e of [-0.22, 0.22]) b.box('metal', RM, 480, 1.4, z + e, 0.02, 1.8, 0.02, '#888', { all: 1 }); b.box('plain', RM, 480, 0.48, z, 0.2, 0.05, 0.5, '#c23b30', { all: 1 }); } } // ブランコ
    { const Q = new T.Matrix4().makeRotationY(-0.14).setPosition(526, 0, 152).premultiply(RM); b.flat('pave', Q, 0, 0.12, 0, 31, 15, '#d5e2e6', 0.3); b.box('plain', Q, 0, 0.35, 0, 26.4, 0.7, 11.4, '#dfe6e8'); b.flat('paint', Q, 0, 0.72, 0, 25, 10, '#58b7d6'); for (let i = 1; i < 5; i++) b.flat('paint', Q, 0, 0.73, -5 + i * 2, 25, 0.12, '#f4f7f7'); for (let i = 0; i < 5; i++) b.box('plain', Q, 13, 0.95, -4 + i * 2, 0.6, 0.5, 0.6, '#eef1f1', { all: 1 }); for (const k of [-1, 1]) { b.box('glassPane', Q, 0, 1.0, k * 7.4, 31, 1.9, 0.04, '#fff', { all: 1 }); b.box('glassPane', Q, k * 15.4, 1.0, 0, 0.04, 1.9, 15, '#fff', { all: 1 }); } }
    for (const x of [494, 496.5, 499]) { b.cyl('metal', RM, x, 4.5, 74, 0.05, 0.07, 9, '#e2e5e7', 8); }
    b.box('plain', RM, 496.5, 7.9, 74.8, 0.03, 1, 1.5, '#ffffff', { all: 1 }); b.cyl('plain', RM, 496.5, 7.9, 74.8, 0.3, 0.3, 0.05, '#c8102e', 16, [0, 0, Math.PI / 2]);
    // 緑のフェンスと植木、北側の校門
    const gate = p => Math.abs(p[0] - 511) < 5 && p[1] < 50, G = '#4f7f5c';
    outer(SCHOOL, (a, q, L, u) => { for (let d = 0; d < L; d += 2) { const e = Math.min(L, d + 2), m = onWall(a, u, (d + e) / 2, -0.3, 0); if (gate([m[0], m[2]])) continue; b.box('metal', RM, ...onWall(a, u, d, -0.3, 0.9), 0.06, 1.8, 0.06, G); for (const y of [0.3, 0.75, 1.2, 1.7]) panel(b, 'metal', a, u, (d + e) / 2, e - d, y, 0.05, -0.3, G), b.quad('metal', RM, [onWall(a, u, e, -0.31, y), onWall(a, u, d, -0.31, y), onWall(a, u, d, -0.31, y + 0.05), onWall(a, u, e, -0.31, y + 0.05)], G);
      if (d % 8 < 2 && r() < 0.8) { const t = onWall(a, u, d, -3.2, 0); if (!gate([t[0], t[2]]) && !inPoly(SCH_MAIN, t[0], t[2]) && !inPoly(SCH_MAIN, t[0], t[2] + 3) && !inPoly(SCH_MAIN, t[0] + 3, t[2])) tree(b, RM, t[0], t[2], 5 + r() * 4, r); } } });
    for (const x of [505.6, 516.4]) b.box('plain', RM, x, 0.95, 39.2, 0.9, 1.9, 0.9, '#a5694c'); b.box('metal', RM, 513.8, 0.7, 39.4, 4.4, 1.2, 0.08, '#c9cdd0', { all: 1 });
    { const g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(RM); grp.add(g); bigSign(g, '平石中央小学校', 0.85, 0.42, 505.6, 1.35, 38.7, Math.PI, '#2a2a2a', '#fff'); }
    cap(b, 'asphalt', [[498, 39.5], [522, 39.5], [522, 49], [498, 47]], 0.012, '#f0f0ee', 0.15);
  }

  // 平石車両基地：線路の南側
  function depot(b, grp) {
    cap(b, 'lot', [[-85, 120], [-20, 100], [42, 85], [10, 345], [-38, 545], [-110, 530]], -0.02, '#c4beb2', 0.12);
    REAL.DEP.forEach((a, i) => { const P = unpack(a); strip(b, 'lot', P, 0, 3, 0.0, '#a59c8c', 0.2); for (const k of [-0.5335, 0.5335]) strip(b, 'rail', P, k, 0.08, 0.06); });
    // 留置中の電車
    REAL.DEP.map(a => unpack(a)).filter(P => { const L = Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]); return L > 85 && P.every(p => p[1] > 95); }).slice(0, 5).forEach(P => {
      const Q = fine(P, 1), c = Q.map(p => p[1] > 225 && p[1] < 330 ? 1 : 0).indexOf(1); if (c < 0 || c + 32 >= Q.length) return;
      for (let j = 0; j < 3; j++) { const p = Q[c + j * 10], q = Q[Math.min(Q.length - 1, c + j * 10 + 9)], M = new T.Matrix4().makeRotationY(-Math.atan2(q[1] - p[1], q[0] - p[0])).setPosition((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2).premultiply(RM); b.box('gloss', M, 0, 1.1, 0, 9.4, 1.3, 2.6, '#f7c600', { all: 1 }); b.box('gloss', M, 0, 2.4, 0, 9.4, 1.4, 2.56, '#111418', { all: 1 }); b.box('gloss', M, 0, 3.3, 0, 9.4, 0.4, 2.5, '#d9dbdc', { all: 1 }); }
    });
  }

  function realBuilding(b, grp, a, r) {
    const s = a[0], fl = a[1], P = orient(unpack(a, 2)), A = -areaOf(P); let bi = 0, bl = 0;
    outer(P, (p, q, L, u) => { if (L > bl) { bl = L; bi = u; } });
    const u = bi, pj = P.map(p => [p[0] * u[0] + p[1] * u[1], -p[0] * u[1] + p[1] * u[0]]), x0 = Math.min(...pj.map(p => p[0])), x1 = Math.max(...pj.map(p => p[0])), z0 = Math.min(...pj.map(p => p[1])), z1 = Math.max(...pj.map(p => p[1])), w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, X = cx * u[0] - cz * u[1], Z = cx * u[1] + cz * u[0], full = A / (w * d) > 0.86;
    const M = new T.Matrix4().makeRotationY(-Math.atan2(u[1], u[0])).setPosition(X, 0, Z).premultiply(RM), depotB = X > -60 && X < 12 && Z > 60;
    const q = sampleRoute(clamp(s, 0, ROUTE_LEN)), tx = q.x - RO[0] - X, tz = q.z - RO[1] - Z, side = -tx * u[1] + tz * u[0] > 0 ? 1 : -1, near = Math.hypot(tx, tz) < 52 && s < 3160;
    if (A < 45) { extrude(b, 'plain', P, 0, 2.7 + r() * 0.5, ['#d9d6cd', '#b9b0a0', '#a9b3b6'][r() * 3 | 0], '#7f7d78'); return; }
    if (A < 260) {
      if (near && r() < 0.65) building(b, M, w, 6.9 + (r() * 2 | 0) * 3.25, d, 'office', r, side, true);
      else if (full) building(b, w >= d ? M : M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2)), Math.max(w, d) - 0.6, 5.5 + r() * 0.5, Math.min(w, d) - 0.6, 'house', r, 1, false);
      else { const rc = ['#5b5f66', '#6d5146', '#474b52', '#7c6a58'][r() * 4 | 0], hh = 5.5; extrude(b, 'house', P, 0, hh, ['#ffffff', '#efe2c8', '#dcd3c4', '#e4cdb8'][r() * 4 | 0], null); outer(P, (p, e, L, v) => { b.quad('plain', RM, [onWall(p, v, -0.5, 0.5, hh - 0.1), onWall(p, v, L + 0.5, 0.5, hh - 0.1), onWall(p, v, L, -1.6, hh + 1.1), onWall(p, v, 0, -1.6, hh + 1.1)], rc); }); cap(b, 'plain', P, hh + 0.75, rc); }
      return;
    }
    const mall = s > 2800 && s < 2860 && A > 6000, ks = s > 2940 && s < 3010 && A > 7000, h = fl ? fl * 3.4 : mall ? 17 : A > 900 ? 8 + r() * 2 : near ? 7 : 6.5 + (r() * 3 | 0) * 3.25;
    const kind = depotB ? (A > 1500 ? 'factory' : 'office') : A > 700 ? 'factory' : r() < 0.5 ? 'office' : 'apart', c = mall ? '#f0dcc0' : ks ? '#f4f2ea' : ['#ffffff', '#dfe8ec', '#ece6d4', '#e6dccb'][r() * 4 | 0];
    extrude(b, kind, P, 0, h, c, '#a19f98', kind === 'factory' ? 1 / 16 : 1 / 13);
    const bandC = depotB ? '#f2bf00' : mall ? '#b0533a' : ks ? '#d8232a' : ['#5b7484', '#8a5a48', '#4f6a58', '#77736a'][r() * 4 | 0];
    outer(P, (p, e, L, v) => { panel(b, 'plain', p, v, L / 2, L + 0.1, h - 1.1, 1.6, 0.08, bandC); });
    if (A > 400) for (let i = 0; i < 3; i++) if (inPoly(P, X + (i - 1) * 6, Z)) b.box('metal', RM, X + (i - 1) * 6, h + 0.8, Z, 2.2, 1.6, 1.8, '#b7babb');
    const name = mall ? 'BELL MALL ベルモール' : ks ? 'ケーズデンキ' : depotB && A > 1500 ? '宇都宮ライトレール 車両基地' : null;
    if (name) { let best = null; outer(P, (p, e, L, v) => { const k = L * Math.max(0, v[1] * 0 + -v[0]); if (!best || k > best.k) best = { k, p, v, L }; }); const W = Math.min(best.L * 0.6, 26); wallSign(grp, name, W, W / 8.5, best.p, best.v, best.L / 2, h - 3.4 + (mall ? -1 : 0), mall ? '#f7f2e6' : ks ? '#ffffff' : '#17181b', mall ? '#a8321f' : ks ? '#d8232a' : '#f7c600'); }
  }

  const projLat = (x, z, ci) => { let m = 1e9; for (let s = ci * CH - 60; s < ci * CH + 260; s += 6) { const p = sampleRoute(s); m = Math.min(m, Math.hypot(x + RO[0] - p.x, z + RO[1] - p.z)); } return m; };
  function realTown(b, grp, r, ci) {
    REAL.B.forEach(a => { if (Math.floor(a[0] / CH) === ci && a[0] < E0) realBuilding(b, grp, a, r); });
    REAL.R.forEach((a, i) => { if (Math.floor(REAL.RS[i] / CH) !== ci) return; const w = a[0], P = unpack(a, 1), y = -0.03 + w * 0.003 + (i % 5) * 0.002; strip(b, 'asphalt', P, 0, w, y, w < 4 ? '#e9dfc8' : '#f0f0ee');
      if (w > 7) { const F = fine(P, 5); for (const k of [-1, 1]) strip(b, 'paint', F, k * (w / 2 - 0.35), 0.13, y + 0.02, WHITE); if (w === 7.6) { for (let j = 0; j + 1 < F.length; j += 2) strip(b, 'paint', [F[j], F[j + 1]], 0, 0.13, y + 0.02, WHITE); for (const k of [-1, 1]) strip(b, 'pave', F, k * (w / 2 + 0.25), 0.4, y + 0.06, CURB); } else strip(b, 'paint', F, 0, 0.14, y + 0.02, w === 8 ? YEL : WHITE); } });
    REAL.L.forEach(([x, z, c]) => { if (c === ci && ci < 24) b.quad(ci < 17 ? 'lot' : 'grass', RM, [[x * 20, -0.1, z * 20 + 20], [x * 20 + 20, -0.1, z * 20 + 20], [x * 20 + 20, -0.1, z * 20], [x * 20, -0.1, z * 20]], ci < 17 ? '#c9c6be' : '#f2ecc6', [[x * 2, z * 2 + 2], [x * 2 + 2, z * 2 + 2], [x * 2 + 2, z * 2], [x * 2, z * 2]], true); });
    REAL.F.forEach(([x, z, c]) => { if (c !== ci || ci > 23 || (x > -3 && x < 4 && z >= 0 && z < 4)) return; const h = Math.abs(Math.sin((Math.floor(x / 3) * 12.98 + Math.floor(z / 2) * 78.2) * 3.1) * 43758) % 1; b.quad('field', RM, [[x * 20, -0.07, z * 20 + 20], [x * 20 + 20, -0.07, z * 20 + 20], [x * 20 + 20, -0.07, z * 20], [x * 20, -0.07, z * 20]], ['#a9b85a', '#c2b562', '#8fa550', '#b8a468', '#9bb457', '#a58f63'][h * 6 | 0], [[x * 2, z * 2 + 2], [x * 2 + 2, z * 2 + 2], [x * 2 + 2, z * 2], [x * 2, z * 2]], true); { const X = x * 20 + 10, Z = z * 20 + 10, q = sampleRoute(ci * CH + 100), dd = Math.hypot(X + RO[0] - q.x, Z + RO[1] - q.z); if (dd < 210 && !REAL.R.some((R, i) => Math.abs(REAL.RS[i] - ci * CH) < 420 && unpack(R, 1).some((p, j, A) => { const e = A[Math.min(A.length - 1, j + 1)], L2 = (e[0] - p[0]) ** 2 + (e[1] - p[1]) ** 2 || 1, t = clamp(((X - p[0]) * (e[0] - p[0]) + (Z - p[1]) * (e[1] - p[1])) / L2, 0, 1); return Math.hypot(p[0] + (e[0] - p[0]) * t - X, p[1] + (e[1] - p[1]) * t - Z) < 14; })) && Math.abs(projLat(X, Z, ci)) > 19) crop(b, new T.Matrix4().makeTranslation(X, 0, Z).premultiply(RM), h, dd < 130, r); }
      if (h > 0.93 && r() < 0.12) tree(b, RM, x * 20 + 10, z * 20 + 10, 6 + r() * 4, r); });
    // 踏切のように道路と平面で交わる場所
    REAL.X.forEach(([s, w, sh]) => { if (Math.floor(s / CH) !== ci || !FUMI.includes(s)) return; const M = frame(s, 0, 0, true), W = w / 2 + (w === 8 ? 2.2 : 0.4), Q = (z0, z1, y0, y1) => b.quad('asphalt', M, [[-W + sh * z1, y1, z1], [W + sh * z1, y1, z1], [W + sh * z0, y0, z0], [-W + sh * z0, y0, z0]], '#fff', undefined, true); Q(-5, 5, 0.19, 0.19); Q(5, 9, 0.19, 0.0); Q(-9, -5, 0.0, 0.19);
      for (const k of [-1, 1]) { b.flat('paint', M, -k * W / 2 + sh * k * 6.6, 0.16, k * 6.6, W - 0.6, 0.4, WHITE); if (w < 8) { b.cyl('metal', M, k * (W + 0.8), 1.5, k * 5.8, 0.05, 0.05, 3, '#c9cccd', 6); b.box('plain', M, k * (W + 0.8), 2.7, k * 5.8, 0.75, 0.75, 0.05, '#f2c21a', { all: 1 }); } } });
    if (ci === 19) route4bypass(b, grp); if (ci === 18) depot(b, grp); if (ci === 21) school(b, grp, r);
  }

  // --- 鬼怒通り・新4号国道・辰街道を流れる車 ---
  const flow = { group: new T.Group(), cars: [], tg: {} };
  {
    worldGroup.add(flow.group); for (const c of 'gyr') flow.tg[c] = lampMat();
    const lanes = []; REAL.FL.forEach(a => { const P = fine(unpack(a, 1), 6), k = a[0], q = sampleRoute(4261), zx = [q.x - RO[0], q.z - RO[1]]; const mk = (Q, off) => { let d = 0; const D = Q.map((p, i) => i ? d += Math.hypot(p[0] - Q[i - 1][0], p[1] - Q[i - 1][1]) : 0); let cr = null; if (k === 2) { let m = 9e9; Q.forEach((p, i) => { const e = Math.hypot(p[0] - zx[0], p[1] - zx[1]); if (e < m) { m = e; cr = D[i]; } }); } lanes.push({ k, P: Q, D, L: d, off, cr }); }; if (k === 2) { mk(P, -2.1); mk(P.slice().reverse(), -2.1); } else { mk(P, k ? -2 : -1.9); mk(P, k ? 2 : 1.9); } });
    lanes.forEach((l, li) => { const n = l.k === 2 ? 4 : l.k === 1 ? 6 : 4; for (let i = 0; i < n; i++) {
      let g; if (FLEET) g = FLEET.add('Car_' + CARK[carNo++ % 7], CARCOL[(i * 5 + li) % 12], flow.group); else { g = new T.Group(); const b = new Batch(); carStatic(b, ID, CARCOL[(i * 5 + li) % 12]); b.build(g, false); flow.group.add(g); }
      g.rotation.order = 'YZX'; flow.cars.push({ g, l, d: (i + 0.4 * (li % 3)) * l.L / n, v: 12, max: l.k === 1 ? 19 : 12.5 }); } });
    // 辰街道の信号：電車が近づくと赤
    const sb = new Batch(), F0 = frame(4261, 0, 0, true);
    for (const k of [-1, 1]) { const M = F0.clone().multiply(new T.Matrix4().makeRotationY(k > 0 ? -Math.PI / 2 : Math.PI / 2)).multiply(new T.Matrix4().makeTranslation(8.5, 0, -7)); sb.cyl('metal', M, 0, 3, 0, 0.09, 0.13, 6, POLE, 9); sb.box('metal', M, 0, 5.7, 1.8, 0.1, 0.1, 3.6, POLE, { all: 1 }); sb.box('metal', M, 0, 5.3, 3.2, 0.24, 0.48, 1.5, '#d8dadb', { all: 1 }); [...'gyr'].forEach((c, j) => { const q = new T.Mesh(lensG, flow.tg[c]); q.position.set(-0.14, 5.3, 2.73 + j * 0.47); q.applyMatrix4(M); flow.group.add(q); }); }
    sb.build(flow.group);
  }
  const flowAt = (l, d) => { d = clamp(d, 0, l.L - 0.01); let i = Math.min(l.P.length - 2, Math.floor(d / l.L * (l.P.length - 1))); while (i > 0 && l.D[i] > d) i--; while (i < l.P.length - 2 && l.D[i + 1] < d) i++; const p = l.P[i], q = l.P[i + 1], t = (d - l.D[i]) / (l.D[i + 1] - l.D[i]); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, (q[0] - p[0]) / (l.D[i + 1] - l.D[i]), (q[1] - p[1]) / (l.D[i + 1] - l.D[i])]; };
  function updateFlow(dt, s) {
    flow.group.visible = s > 2500 && s < 5000; if (!flow.group.visible) return;
    const e = (GAME.sHero - 4261) * GAME.dir, f = (4261 - GAME.sOpp) * GAME.dir, stop = (e > -150 && e < 34) || (f > -150 && f < 34);
    for (const c of 'gyr') flow.tg[c].color.copy((stop ? 'r' : 'g') === c ? lampOn[c] : lampOff[c]);
    flow.cars.forEach(c => {
      let lim = 99; const l = c.l; if (l.cr !== null && stop) { const d = l.cr - 11 - c.d; if (d > -2 && d < 60) lim = d; }
      flow.cars.forEach(o => { if (o === c || o.l !== l) return; const d = o.d - c.d - 6.6; if (d > -6 && d < 45) lim = Math.min(lim, d); });
      const want = lim < 60 ? Math.min(c.max, Math.sqrt(Math.max(0, lim) * 5)) : c.max; c.v += clamp(want - c.v, -7 * dt, 2 * dt); if (lim <= 0.2) c.v = 0;
      c.d += c.v * dt; if (c.d > l.L && !flow.cars.some(o => o !== c && o.l === l && o.d < 9)) c.d = 0;
      const [x, z, ux, uz] = flowAt(l, c.d), y = l.k === 1 ? hwY(z, 0) + 0.03 : 0.01, y2 = l.k === 1 ? hwY(z + uz * 2, 0) + 0.03 : 0.01, up = l.cr !== null ? 0.19 * clamp((9.5 - Math.abs(c.d - l.cr)) / 4, 0, 1) : 0;
      c.g.position.set(RO[0] + x - uz * l.off, y + up, RO[1] + z + ux * l.off); c.g.rotation.y = -Math.atan2(uz, ux); c.g.rotation.z = Math.atan((y2 - y) / 2);
    });
  }

  // =========================================================================
  // 6c. 鬼怒川〜飛山〜清原工業団地〜ゆいの杜〜芳賀・高根沢工業団地〜終点の先
  //     建物の形・道路・土地の使われ方は地図データ、谷の高さは標高データによる
  // =========================================================================
  const E = REAL.E, E0 = 4790;
  // 位置(実測座標)→ [路線上の距離s, 横位置lat]
  const projS = (x, z, s) => { let l = 0; for (let i = 0; i < 4; i++) { const p = sampleRoute(s), dx = x + RO[0] - p.x, dz = z + RO[1] - p.z; s = clamp(s + dx * Math.cos(p.heading) - dz * Math.sin(p.heading), 0, ROUTE_LEN); l = dx * p.nx + dz * p.nz; } return [s, l]; };
  const byChunk = new Map(), put = (s, k, v) => { const c = Math.floor(clamp(s, 0, ROUTE_LEN - 1) / CH); if (!byChunk.has(c)) byChunk.set(c, { cells: [], roads: [], b: [] }); byChunk.get(c)[k].push(v); };
  const inFlood = s => s > 4872 && s < 5560;
  const ARENA0 = [[4135, -214, 88], [3930, 1252, 84]];
  const CELLS = new Map(), cellAt = (i, j) => CELLS.get(i * 1000 + j);
  { // 土地区画（20m角）
    const pts = []; for (let s = E0; s <= ROUTE_LEN; s += 20) { const p = sampleRoute(s); pts.push([s, p.x - RO[0], p.z - RO[1]]); }
    let last = 0;
    E.G.forEach((row, j) => { let i = 0; for (const [, ch, n] of row.matchAll(/([^\d])(\d*)/g)) for (let q = 0; q < (+n || 1); q++, i++) { if (ch === ' ') continue; const x = E.GO[0] + i * 20, z = E.GO[1] + j * 20; let m = 1e12; for (let k = 0; k < pts.length; k++) { const d = (pts[k][1] - x - 10) ** 2 + (pts[k][2] - z - 10) ** 2; if (d < m) { m = d; last = k; } } const c = { ch, x, z, i, j, s: pts[last][0], al: Math.sqrt(m) }; CELLS.set(i * 1000 + j, c); if (!inFlood(c.s) && !ARENA0.some(a => Math.hypot(a[0] - x - 10, a[1] - z - 10) < a[2])) put(c.s, 'cells', c); } });
  }
  // 競技場：地図の中心位置と大きさに合わせる [x, z, 半径, 種類]
  const ARENA = [[4135, -214, 100, 'foot'], [3930, 1252, 92, 'base']].map(a => { let m = 1e9, at = 0; for (let s = 7000; s < 9800; s += 10) { const p = sampleRoute(s), d = Math.hypot(p.x - RO[0] - a[0], p.z - RO[1] - a[1]); if (d < m) { m = d; at = s; } } return [...a, at, m]; });
  const inArena = (x, z, m = 0) => ARENA.some(a => Math.hypot(a[0] - x, a[1] - z) < a[2] + m);
  function arena(b, grp, [X, Z, R, kind]) {
    const M = new T.Matrix4().makeTranslation(X, 0, Z).premultiply(RM), g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(M); grp.add(g); b.flat('pave', M, 0, -0.04, 0, R * 1.9, R * 1.9, '#e6dfd2', 0.2);
    const N = 48, P = [], f = kind === 'foot'; // 客席の断面を一周させる
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), e = f ? 0.34 : 0.8, rx = f ? 44 : 60, rz = f ? 63 : 60, u = Math.sign(c) * Math.pow(Math.abs(c), e), v = Math.sign(q) * Math.pow(Math.abs(q), e), H = f ? (c < -0.6 ? 11 : c > 0.6 ? 9 : 6.5) : (c * 0.7 - q * 0.7 < -0.35 ? 11 : 4.5), D = H * 1.9; P.push([[u * rx, 1.2, v * rz], [u * (rx + D), H, v * (rz + D)], [u * (rx + D + 0.6), H, v * (rz + D + 0.6)], [u * (rx + D + 1.5), 0, v * (rz + D + 1.5)], H]); }
    for (let i = 0; i < N; i++) { const p = P[i], q = P[(i + 1) % N], n = Math.max(3, Math.round(p[4] / 1.1)), mix = (a, c, t) => a.map((v, j) => v + (c[j] - v) * t); for (let k = 0; k < n; k++) b.quad('plain', M, [mix(p[0], p[1], k / n), mix(p[0], p[1], (k + 1) / n), mix(q[0], q[1], (k + 1) / n), mix(q[0], q[1], k / n)], (i % 6 === 0) ? '#d9d7d0' : f ? (k % 2 ? '#2f8d52' : '#e7e9e4') : (k % 2 ? '#2d6fae' : '#dfe4e8')); b.quad('plain', M, [p[1], p[2], q[2], q[1]], '#cfcdc6'); b.quad('panel', M, [p[2], p[3], q[3], q[2]], '#ece9e1', [[0, 1], [0, 0], [1, 0], [1, 1]]); b.quad('plain', M, [[p[0][0], 0, p[0][2]], p[0], q[0], [q[0][0], 0, q[0][2]]], '#b9bcb6'); }
    if (f) { b.flat('grass', M, 0, 0.0, 0, 88, 126, '#c8ff9a', 0.1); for (const x of [-34, 34]) b.flat('paint', M, x, 0.03, 0, 0.14, 105, WHITE); for (const z of [-52.5, 0, 52.5]) b.flat('paint', M, 0, 0.03, z, 68, 0.14, WHITE); for (const k of [-1, 1]) { b.flat('paint', M, 0, 0.03, k * 36, 40.3, 0.14, WHITE); for (const x of [-20.15, 20.15]) b.flat('paint', M, x, 0.03, k * 44.2, 0.14, 16.5, WHITE); b.box('metal', M, 0, 2.44, k * 52.5, 7.4, 0.12, 0.12, '#fff', { all: 1 }); for (const x of [-3.7, 3.7]) b.box('metal', M, x, 1.22, k * 52.5, 0.12, 2.44, 0.12, '#fff', { all: 1 }); } for (let i = 0; i < 36; i++) { const a = i / 18 * Math.PI, c = (i + 1) / 18 * Math.PI, w = 9.15, v = 9.05; b.quad('paint', M, [[Math.cos(a) * v, 0.03, Math.sin(a) * v], [Math.cos(c) * v, 0.03, Math.sin(c) * v], [Math.cos(c) * w, 0.03, Math.sin(c) * w], [Math.cos(a) * w, 0.03, Math.sin(a) * w]].reverse(), WHITE, undefined, true); if (i > 16) break; }
      b.box('plain', M, -58, 16, 0, 20, 0.5, 96, '#f2f3f1', { all: 1 }); for (let z = -45; z <= 45; z += 15) b.box('metal', M, -65, 13, z, 0.4, 6, 0.4, '#d5d8d9', { all: 1 }); bigSign(g, 'グリーンスタジアム', 34, 3.2, -68.6, 8, 0, -Math.PI / 2, '#1f7a45', '#fff'); }
    else { b.flat('grass', M, 0, 0.0, 0, 118, 118, '#c8ff9a', 0.1); const Q = M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 4).setPosition(-26, 0, 26)); b.flat('lot', Q, 14, 0.02, 0, 42, 42, '#c79a6a', 0.12); b.flat('grass', Q, 14, 0.03, 0, 24, 24, '#c8ff9a', 0.1); bigSign(g, '清原球場', 18, 3, -R * 0.86, 7, 0, -Math.PI / 2, '#1d4f8a', '#fff'); }
    for (const [x, z] of [[-74, -74], [74, -74], [-74, 74], [74, 74]]) { b.cyl('metal', M, x, 17, z, 0.45, 0.9, 34, '#c9cdd0', 10); b.box('metal', M, x, 34, z, 9, 5, 0.6, '#9ea4a8', { all: 1 }); const L = M.clone().multiply(new T.Matrix4().makeRotationY(Math.atan2(-x, -z)).setPosition(x, 34, z)); for (let i = 0; i < 12; i++) b.box('lamp', L, (i % 4) * 2 - 3, (i / 4 | 0) * 1.4 - 1.4, 0.6, 1.3, 1, 0.3, '#fff', { all: 1 }); }
  }
  const roadHash = new Map(), rk = (x, z) => Math.floor(x / 10) * 10007 + Math.floor(z / 10);
  const nearRoad = (x, z, m, but = -1) => { for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) for (const q of roadHash.get(rk(x + a * 10, z + c * 10)) || []) if (q[3] !== but && Math.hypot(q[0] - x, q[1] - z) < q[2] + m) return true; return false; };
  const crossRoad = (x, z, m, an) => { for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) for (const q of roadHash.get(rk(x + a * 10, z + c * 10)) || []) if (Math.abs(Math.sin(q[4] - an)) > 0.45 && Math.hypot(q[0] - x, q[1] - z) < q[2] + m) return true; return false; };
  const JN = []; // 大通りの歩道が切れる所（脇道の出入口）
  E.R.forEach((a, i) => {
    const s0 = E.RS[i]; if (inFlood(s0)) return; const w = a[0], cls = E.RC[i], F = fine(unpack(a, 1), 5); let run = [], pl = null, S = s0;
    const flush = () => { if (run.length > 1) put(s0, 'roads', { w, cls, P: run, i, s: s0 }); run = []; };
    F.forEach((p, n) => {
      const k = rk(p[0], p[1]); if (!roadHash.has(k)) roadHash.set(k, []); roadHash.get(k).push([p[0], p[1], w / 2, i, Math.atan2(F[Math.min(F.length - 1, n + 1)][1] - F[Math.max(0, n - 1)][1], F[Math.min(F.length - 1, n + 1)][0] - F[Math.max(0, n - 1)][0])]);
      const [s, l] = projS(p[0], p[1], S); S = s; const st = s > 10590 && s < ROUTE_LEN - 2;
      if (st && pl !== null && Math.abs(l) < 40 && Math.sign(l) === Math.sign(pl) && (Math.abs(l) - 14) * (Math.abs(pl) - 14) < 0) JN.push({ s, k: Math.sign(l), w });
      if (st && pl !== null && Math.sign(l) !== Math.sign(pl) && Math.abs(l) < 14 !== Math.abs(pl) < 14) JN.push({ s, k: Math.sign(Math.abs(l) > 14 ? l : pl), w });
      if (st && Math.abs(l) < 12.2) flush(); else run.push(p); pl = l;
    }); flush();
  });
  E.B.forEach((a, i) => { if (!inFlood(a[0]) && !inArena(a[2] / 10, a[3] / 10)) put(a[0], 'b', [a, i]); });
  const XE = E.X.filter(x => x[0] > 5560), nearX = (s, m) => XE.some(x => Math.abs(x[0] - s) < x[1] / 2 + m);
  const atJn = (s, k, m) => JN.some(j => j.k === k && Math.abs(j.s - s) < j.w / 2 + m);
  const sideGaps = (a, b, k) => { let o = [[a, b]]; JN.forEach(j => { if (j.k !== k || j.s < a - 9 || j.s > b + 9) return; const h = j.w / 2 + 0.6; o = o.flatMap(([p, q]) => j.s + h <= p || j.s - h >= q ? [[p, q]] : [[p, j.s - h], [j.s + h, q]].filter(r => r[1] - r[0] > 0.3)); }); return o; };

  const SKIPN = /院|整体|DELIGHT|ブルーマン|居酒屋|Dance|公民館|通信隊|変電所|保安/;
  const isPlant = s => (s > 7150 && s < 10350) || s > 12040;
  function gableRoof(b, M, w, d, y, t, hex, wallC, m = 'metal') { // 切妻の折板屋根（棟はx方向）
    const X = w / 2 + 0.4, Z = d / 2 + 0.4; b.quad(m, M, [[-X, y, Z], [X, y, Z], [X, y + t, 0], [-X, y + t, 0]], hex); b.quad(m, M, [[X, y, -Z], [-X, y, -Z], [-X, y + t, 0], [X, y + t, 0]], hex);
    for (const s of [-1, 1]) b.quad('plain', M, s > 0 ? [[X - 0.4, y, d / 2], [X - 0.4, y, -d / 2], [X - 0.4, y + t, 0], [X - 0.4, y + t, 0]] : [[-X + 0.4, y, -d / 2], [-X + 0.4, y, d / 2], [-X + 0.4, y + t, 0], [-X + 0.4, y + t, 0]], wallC);
  }
  // 工場・倉庫：屋根と外壁の組み合わせ、搬入口、屋上の換気設備、タンク、煙突
  function plant(b, grp, P, M, w, d, A, h, r, side, y0, al) {
    const v = r(), full = A / (w * d) > 0.88, c = pick(r, ['#ffffff', '#e6edf0', '#efe9da', '#dfe6dc', '#d8dfe6']), bc = pick(r, ['#2f6ea3', '#3c7f62', '#8a5a48', '#c0392b', '#54616b', '#2b8f9b']);
    if (full && v < 0.34) { extrude(b, 'corr', P, y0, h, c, null, 1 / 13); const t = Math.min(5, Math.min(w, d) * 0.1); const Q = w >= d ? M : M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2)), W = Math.max(w, d), D = Math.min(w, d); gableRoof(b, Q, W, D, h, t, pick(r, ['#8fa3ad', '#7f8f86', '#9b8f86', '#6f8597']), '#dfe4e5'); for (let i = 0; i < Math.min(9, W / 9 | 0); i++) { const x = -W / 2 + (i + 0.5) * 9; if (Math.abs(x) < W / 2 - 3) { b.cyl('metal', Q, x, h + t + 0.5, 0, 0.55, 0.55, 1.1, '#d5dadc', 12); b.geo('metal', Q.clone().multiply(scaleM(x, h + t + 1.1, 0, 0.72, 0.42, 0.72)), sphereG, '#c2c9cc'); } } }
    else if (full && v < 0.55 && w > 26) { extrude(b, 'corr', P, y0, h, c, '#8d979c', 1 / 13); const n = Math.min(12, Math.max(3, Math.round(w / 9))), q = w / n; for (let i = 0; i < n; i++) { const x = -w / 2 + i * q, e = d / 2 - 0.2, t = 3; b.quad('metal', M, [[x, h, e], [x + q, h + t, e], [x + q, h + t, -e], [x, h, -e]], '#93a4ab'); b.quad('gloss', M, [[x + q, h, e], [x + q, h, -e], [x + q, h + t, -e], [x + q, h + t, e]], '#8fb3c2'); b.quad('plain', M, [[x, h, e], [x + q, h, e], [x + q, h + t, e], [x, h, e]], '#d5dadb'); b.quad('plain', M, [[x + q, h, -e], [x, h, -e], [x + q, h + t, -e], [x + q, h + t, -e]], '#d5dadb'); } }
    else { extrude(b, v < 0.8 ? 'panel' : 'factory', P, y0, h, c, '#a7aaa6', v < 0.8 ? 1 / 13 : 1 / 16); outer(P, (p, e, L, u) => panel(b, 'plain', p, u, L / 2, L + 0.1, h - 1.0, 1.0, 0.07, bc)); outer(P, (p, e, L, u) => b.quad('plain', RM, [onWall(p, u, L, -0.05, h), onWall(p, u, 0, -0.05, h), onWall(p, u, 0, -0.05, h + 0.6), onWall(p, u, L, -0.05, h + 0.6)], '#cfd3d1')); if (full && A > 2600) { const w2 = w * 0.34, x = (r() - 0.5) * w * 0.4; b.box('ribbon', M, x, h + 2, 0, w2, 4, d * 0.46, '#ffffff', { uvs: 1 / 13, top: '#a7aaa6' }); } }
    if (!full) return;
    const zf = side * d / 2; // 道路側の搬入口・人の出入口・屋上の機器
    const n = Math.min(7, w / 9 | 0); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 7.4; b.box('metal', M, x, 2, zf + side * 0.04, 4.2, 4, 0.1, i % 3 === 1 ? '#6f7b82' : '#b9c1c5', { all: 1 }); for (let q = 1; q < 6; q++) b.box('metal', M, x, q * 0.66, zf + side * 0.1, 4.2, 0.04, 0.03, '#7d868b', { all: 1 }); if (r() < 0.25 && al - Math.hypot(w, d) / 2 > 26) truckInto(b, M.clone().multiply(new T.Matrix4().makeRotationY(-side * Math.PI / 2).setPosition(x, 0, zf + side * 4.8)), pick(r, ['#e9ebeb', '#2f6ea3', '#3c7f62']), r() < 0.4 ? 6 : 3.6); }
    if (n > 1) b.box('plain', M, 0, 4.5, zf + side * 1.2, n * 7.4, 0.22, 2.5, '#d6dadb', { all: 1 });
    if (v >= 0.55) for (let i = 0; i < Math.min(8, A / 500 | 0); i++) { const x = (r() - 0.5) * w * 0.8, z = (r() - 0.5) * d * 0.75; b.box('metal', M, x, h + 0.8, z, 1.8 + r() * 2.4, 1.6, 1.8, '#b7babb', { all: 1 }); if (i % 3 === 0) b.box('metal', M, x + 2.6, h + 0.9, z, 3.4, 0.6, 0.6, '#c9ced0', { all: 1 }); }
    if (A > 1800 && r() < 0.4) { const x = -w / 2 + 3, k = 2 + (r() * 3 | 0); for (let i = 0; i < k; i++) { b.cyl('gloss', M, x + i * 4, 3.4, -zf - side * 3, 1.5, 1.5, 6.8, '#e6eaeb', 18); b.geo('gloss', M.clone().multiply(scaleM(x + i * 4, 6.8, -zf - side * 3, 1.5, 0.5, 1.5)), sphereG, '#dfe4e5'); } b.box('metal', M, x + k * 2, 5.4, -zf - side * 1.2, k * 4, 0.24, 0.24, '#9aa4a8', { all: 1 }); }
    if (A > 5000 && r() < 0.35) { const x = w * 0.36, H = h + 13; b.cyl('plain', M, x, H / 2, -zf * 0.6, 0.55, 0.9, H, '#dcdedd', 14); for (const y of [H - 1.5, H - 5]) b.cyl('plain', M, x, y, -zf * 0.6, 0.66, 0.7, 1.4, '#c8372d', 14); }
  }
  // ロードサイドの店：ガラスの正面、色帯、看板塔
  function shop(b, grp, P, M, w, d, A, h, r, side, name, y0, lift) {
    const c = pick(r, ['#c8372d', '#1f6fb2', '#2b8f55', '#e0902a', '#4a3a30', '#17337a']), zf = side * d / 2, H = Math.max(4.6, h);
    extrude(b, r() < 0.5 ? 'panel' : 'plain', P, y0, H, pick(r, ['#f6f4ee', '#e9e2d3', '#d9d3c7', '#c9b49a']), '#9b9a95'); outer(P, (p, e, L, u) => { panel(b, 'plain', p, u, L / 2, L + 0.16, H - 1.25, 1.35, 0.1, c); });
    if (A / (w * d) > 0.8) { const W = w * 0.72; b.box('glass', M, 0, 1.5, zf + side * 0.02, W, 2.7, 0.18, '#ffffff', { uvs: 1 / 13 }); b.box('plain', M, 0, 3.15, zf + side * 0.8, W + 1.5, 0.2, 1.8, '#e3e3de', { all: 1 }); for (let i = 0; i < 3; i++) b.box('metal', M, (i - 1) * w * 0.22, H + 0.6, -zf * 0.3, 1.7, 1.2, 1.2, '#b7babb', { all: 1 }); }
    if (name) { const g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(M); g.position.y += lift; grp.add(g); const W = Math.min(w * 0.7, 2 + name.length * 1.15); bigSign(g, name, W, Math.min(1.5, W / name.length * 1.35), 0, H - 0.55, zf + side * 0.2, side > 0 ? 0 : Math.PI, c, '#fff');
      if (r() < 0.7) { const x = w / 2 + 3, z = zf + side * 6; b.cyl('metal', M, x, 4, z, 0.16, 0.2, 8, '#d5d8da', 10); for (const e of [-1, 1]) bigSign(g, name, 4.2, 1.8, x, 7.4, z + e * 0.16, e > 0 ? 0 : Math.PI, c, '#fff'); b.box('metal', M, x, 7.4, z, 4.3, 1.9, 0.26, '#e6e8e8', { all: 1 }); } }
  }
  function townBuilding(b, grp, a, i, r, sl) {
    const s = a[0], fl = a[1], P = orient(unpack(a, 2)), A = -areaOf(P); if (P.length < 3 || A < 6) return; let u = null, bl = 0; outer(P, (p, q, L, v) => { if (L > bl) { bl = L; u = v; } });
    const V = P.map(p => projS(p[0], p[1], s)); if (V.some(([q, l]) => Math.abs(l) < (q > 10585 ? 16.2 : 6.2))) return; // 線路・大通りにかかる誤差は省く
    const pj = P.map(p => [p[0] * u[0] + p[1] * u[1], -p[0] * u[1] + p[1] * u[0]]), X0 = Math.min(...pj.map(p => p[0])), X1 = Math.max(...pj.map(p => p[0])), Z0 = Math.min(...pj.map(p => p[1])), Z1 = Math.max(...pj.map(p => p[1])), w = X1 - X0, d = Z1 - Z0, cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2, X = cx * u[0] - cz * u[1], Z = cx * u[1] + cz * u[0], fill = A / (w * d);
    const M = new T.Matrix4().makeRotationY(-Math.atan2(u[1], u[0])).setPosition(X, 0, Z).premultiply(RM), [ps, lat] = projS(X, Z, s), al = Math.abs(lat), lift = sl ? Math.max(...V.map(v => terrainY(v[0]))) : 0, y0 = sl ? -2.5 : 0;
    if (sl) b.lift = () => lift;
    const q = sampleRoute(ps), tx = q.x - RO[0] - X, tz = q.z - RO[1] - Z, side = -tx * u[1] + tz * u[0] > 0 ? 1 : -1, ind = isPlant(s), name = E.N[i] && !SKIPN.test(E.N[i]) ? E.N[i] : null, far = al > 170;
    if (A < 45) extrude(b, r() < 0.5 ? 'corr' : 'plain', P, y0, 2.6 + r() * 0.8, pick(r, ['#d9d6cd', '#b9b0a0', '#a9b3b6', '#c7cfc9']), '#7f7d78');
    else if (!ind && !name && A < 260) {
      if (fill > 0.84) house(b, w >= d ? M : M.clone().multiply(new T.Matrix4().makeRotationY(Math.PI / 2)), Math.max(w, d) - 0.6, 5.4 + r() * 0.5, Math.min(w, d) - 0.6, r, w >= d ? side : 1, far);
      else { const rc = pick(r, ROOFC), hh = 5.5; extrude(b, 'house', P, 0, hh, pick(r, ['#ffffff', '#efe2c8', '#dcd3c4', '#e4cdb8', '#c7d2d3']), null, 1 / 11); outer(P, (p, e, L, v) => b.quad('plain', RM, [onWall(p, v, -0.5, 0.5, hh - 0.1), onWall(p, v, L + 0.5, 0.5, hh - 0.1), onWall(p, v, L, -1.6, hh + 1.1), onWall(p, v, 0, -1.6, hh + 1.1)], rc)); cap(b, 'plain', P, hh + 0.75, rc); }
    } else if (!ind && (name || (s > 10585 && A > 260 && A < 7000 && al < 190 && r() < 0.6)) && !(fl > 3)) shop(b, grp, P, M, w, d, A, fl > 1 ? fl * 3.6 : 5 + Math.min(4, A / 900), r, side, name, y0, lift);
    else {
      const big = ind && A > 520, h = fl ? fl * 3.7 : big ? 7 + r() * 5 + Math.min(4, A / 5000) : ind ? 4 + (r() * 3 | 0) * 3.25 : 6.5 + (r() * 3 | 0) * 3.25;
      if (big && !(fl > 3)) plant(b, grp, P, M, w, d, A, h, r, side, y0, al);
      else { const k = pick(r, ind ? ['office', 'ribbon', 'panel'] : ['apart', 'brick', 'office', 'ribbon', 'apart']); extrude(b, k, P, y0, h, pick(r, ['#ffffff', '#efe6d6', '#e3e6e8', '#d9c4ac']), '#a19f98'); outer(P, (p, e, L, v) => { panel(b, 'plain', p, v, L / 2, L + 0.1, h - 0.4, 0.95, 0.08, '#d5d3cb'); }); if (inPoly(P, X, Z)) { b.box('plain', M, 0, h + 1.2, 0, 3.6, 2.4, 3, '#cfccc4'); if (A > 200) b.cyl('plain', M, 3.4, h + 0.9, 0, 0.9, 0.9, 1.8, '#dfe3e4', 12); } }
      if (name) { let best = null; outer(P, (p, e, L, v) => { const n = [-v[1], v[0]], k = L * Math.max(0.02, (n[0] * tx + n[1] * tz) / (Math.hypot(tx, tz) || 1)); if (!best || k > best.k) best = { k, p, v, L }; }); const W = Math.min(best.L * 0.6, 2 + name.length * 1.7), hh = Math.min(2.4, W / name.length * 1.3), g = new T.Group(); g.userData.own = grp.userData.own; g.position.y = lift; grp.add(g); wallSign(g, name, W, hh, best.p, best.v, best.L / 2, h - hh * 0.5 - 1.2, '#f4f5f4', '#1d3c6e'); }
    }
    b.lift = null;
  }

  // 20m角の土地：林・公園・畑・果樹・工場敷地・駐車場・運動場・池
  function landCell(b, c, r, lf) {
    const { ch, x, z, s, al } = c, near = al < 105, X = x + 10, Z = z + 10, h = Math.abs(Math.sin((Math.floor(c.i / 3) * 12.98 + Math.floor(c.j / 2) * 78.2) * 3.1) * 43758) % 1, h2 = Math.abs(Math.sin(c.i * 91.7 + c.j * 37.3) * 9871) % 1, clear = s > 10585 ? 19 : 9;
    const Q = (m, y, hex, uv = 0.1) => { if (lf) { b.lift = lf; for (const p of [0, 10]) for (const q of [0, 10]) b.flat(m, RM, x + 5 + p, y, z + 5 + q, 10, 10, hex, uv); } else b.flat(m, RM, X, y, Z, 20, 20, hex, uv); };
    const M = new T.Matrix4().makeTranslation(X, 0, Z).premultiply(RM), up = () => { if (lf) { const v = lf(X + RO[0], Z + RO[1]); b.lift = () => v; } };
    const ok = (px, pz, m) => { if (al < clear + 16) { const q = projS(px, pz, s); if (Math.abs(q[1]) < clear) return false; } return !nearRoad(px, pz, m); };
    const T1 = (n, H0, H1, kinds) => { up(); for (let i = 0; i < n; i++) { const px = x + 1.5 + r() * 17, pz = z + 1.5 + r() * 17; if (ok(px, pz, 1.6)) tree(b, RM, px, pz, H0 + r() * H1, r, pick(r, kinds), al < 60 ? 0 : 1); } };
    if (ch === 'W') { Q('grass', -0.06, '#b9c490'); T1(near ? 7 : al < 220 ? 5 : 3, 9, 7, h < 0.35 ? ['cedar', 'cedar', 'broad'] : ['broad', 'broad', 'zelkova', 'conifer']); if (near) for (let i = 0; i < 6; i++) { const px = x + r() * 20, pz = z + r() * 20; if (ok(px, pz, 0.6)) tuft(b, RM, px, pz, 1.8, 0.8, '#a9bf83', r); } }
    else if (ch === 'G') { Q('grass', -0.06, '#d6f7a4'); if (h2 < 0.7) T1(near ? 3 : 2, 5, 6, ['broad', 'zelkova', 'cherry', 'ginkgo']); if (near && h2 < 0.35) { const px = x + 4 + h2 * 20, pz = z + 6; if (ok(px, pz, 2)) streetItem(b, M.clone().multiply(new T.Matrix4().makeTranslation(px - X, 0, pz - Z)), () => h2 / 0.7); } }
    else if (ch === 'F') { Q('field', -0.055, ['#a9b85a', '#c2b562', '#8fa550', '#b8a468', '#9bb457', '#a58f63'][h * 6 | 0]); up(); if (al > 17 && !nearRoad(X, Z, 9)) crop(b, M, h, al < 90, r); }
    else if (ch === 'O') { Q('grass', -0.06, '#e4ecae'); up(); if (al > 17) crop(b, M, 0.62, true, r); }
    else if (ch === 'U') { Q('water', -0.05, '#fff', 0.05); if (near) for (let i = 0; i < 4; i++) tuft(b, RM, x + r() * 20, z + (r() < 0.5 ? 0.5 : 19.5), 1.4, 1.1, '#c7cf8d', r); }
    else if (ch === 'P') Q(h2 < 2 && s > 8700 && s < 9400 ? 'grass' : 'lot', -0.055, s > 8700 && s < 9400 ? '#bff08e' : '#e2caa0', 0.1);
    else if (ch === 'K') {
      Q('asphalt', -0.052, '#dcdcda', 0.15); up(); if (al > clear + 14 && !nearRoad(X, Z, 8)) for (const k of [-1, 1]) for (let i = 0; i < 7; i++) { b.flat('paint', RM, x + 1 + i * 3, -0.02, Z + k * 5.5, 0.12, 4.8, WHITE); if (i < 6 && al < 260 && r() < 0.42) carInto(b, M.clone().multiply(new T.Matrix4().makeRotationY(r() < 0.8 ? Math.PI / 2 : -Math.PI / 2).setPosition(i * 3 - 7.5, -0.02, k * 5.5)), pick(r, CARCOL), pick(r, CARK), al < 45 ? 1 : 2); }
    } else if (ch === 'I' || ch === 'i') {
      Q('lot', -0.06, h < 0.5 ? '#cfccc4' : '#c4c3bd', 0.12); if (ch === 'i') return;
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([p, q]) => cellAt(c.i + p, c.j + q)).some(o => !o || o.ch === 'r' || o.ch === 'g' || o.ch === 'F' || o.ch === '.');
      const belt = s > 12040 && al < 36 && h2 < 0.88; // 大通りに面した緑地帯
      if (belt || (edge && h2 < 0.75)) { Q('grass', -0.05, '#f1f8dc'); T1(belt ? 4 : al < 60 ? 3 : 2, 6, 6, ['broad', 'zelkova', 'conifer', 'ginkgo', 'broad']); if (belt) { up(); for (let i = 0; i < 7; i++) { const px = x + r() * 20, pz = z + r() * 20; if (ok(px, pz, 1)) tree(b, RM, px, pz, 1.1 + r() * 0.8, r, 'shrub'); } } }
      else if (al > clear + 16 && al < 230 && !nearRoad(X, Z, 8)) { up(); if (h2 < 0.10) for (let i = 0; i < 3; i++) for (let j = 0; j < (i % 2) + 1; j++) b.box('corrBox', M, -4, 1.3 + j * 2.6, i * 3.2 - 4, 6.06, 2.59, 2.44, ['#a3432f', '#2f6ea3', '#3f7a5a'][(i + j) % 3], { all: 1 }); else if (h2 < 0.17) truckInto(b, M, pick(r, ['#e9ebeb', '#2f6ea3', '#c0392b']), 6); else if (h2 < 0.22) for (let i = 0; i < 6; i++) b.box('plain', M, (i % 3) * 1.6 - 2, 0.5 + (i / 3 | 0) * 0.9, 0, 1.2, 0.85, 1.1, '#a98458', { all: 1 }); else if (h2 < 0.26) for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const S = new T.Matrix4().makeRotationX(0.35).setPosition(j * 8 - 4, 1.3, i * 6 - 6).premultiply(M); b.box('gloss', S, 0, 0, 0, 7.4, 0.08, 3.6, '#16233d', { all: 1 }); for (let q = -3; q < 4; q++) b.box('metal', S, q * 1.05, 0.05, 0, 0.04, 0.02, 3.6, '#93a0b0', { all: 1 }); b.box('metal', M, j * 8 - 4, 0.6, i * 6 - 6, 7, 1.2, 0.1, '#9aa1a5', { all: 1 }); } }
    } else if (ch === 'H' || ch === 'h') { Q('lot', -0.06, '#d3cbb9', 0.12); if (ch === 'H' && h2 < 0.4) T1(1, 3, 3, ['cherry', 'broad', 'shrub']); }
    else if (ch === '.') { if (al < 60 && h2 < 0.55) { up(); for (let i = 0; i < 5; i++) { const px = x + r() * 20, pz = z + r() * 20; if (ok(px, pz, 0.6)) tuft(b, RM, px, pz, 1.3, 0.5 + r() * 0.5, i % 2 ? '#dfe09a' : '#c3d68e', r); } } if (h2 > 0.93 && al < 220) T1(2, 4, 5, ['broad', 'cherry', 'shrub']); }
    b.lift = null;
  }

  function townRoad(b, R, r, lf) {
    const { w, cls, P, i } = R, y = -0.03 + w * 0.003 + (i % 5) * 0.002, main = w > 7; b.lift = lf;
    strip(b, 'asphalt', P, 0, w, y, cls === 'k' ? '#d9c7a4' : w < 4 ? '#e2e0da' : '#f0f0ee');
    if (main) {
      const X = P.map((p, j) => { const A = P[Math.max(0, j - 1)], B = P[Math.min(P.length - 1, j + 1)], an = Math.atan2(B[1] - A[1], B[0] - A[0]), n = [-Math.sin(an), Math.cos(an)]; return [-1, 0, 1].map(k => crossRoad(p[0] + n[0] * k * w / 2, p[1] + n[1] * k * w / 2, 0.8, an)); });
      const runs = (k, f) => { let q = []; P.forEach((p, j) => { if (X[j][k + 1] || (k && X[j][1])) { if (q.length > 1) f(q); q = []; } else q.push(p); }); if (q.length > 1) f(q); };
      for (const k of [-1, 1]) runs(k, q => { strip(b, 'pave', q, k * (w / 2 + 1.35), 2.3, -0.038, '#e6dccf'); strip(b, 'paint', q, k * (w / 2 - 0.35), 0.13, y + 0.02, WHITE); });
      runs(0, q => { for (let j = 0; j + 1 < q.length; j += 2) strip(b, 'paint', [q[j], q[j + 1]], 0, 0.14, y + 0.02, WHITE); });
    }
    // 街路樹・街灯・電柱
    const step = main ? 5 : 8; for (let j = 3; j < P.length - 2; j += step) {
      const p = P[j], q = P[j + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], [s, l] = projS(p[0], p[1], R.s), al = Math.abs(l); if (al > 200) continue;
      for (const k of main ? [-1, 1] : cls === 'k' || cls === 'v' ? [] : [i % 2 ? 1 : -1]) {
        const o = w / 2 + (main ? 1.5 : 0.7), x = p[0] - u[1] * k * o, z = p[1] + u[0] * k * o, t = projS(x, z, s); if (Math.abs(t[1]) < (s > 10585 ? 17.5 : 8) || nearRoad(x, z, 1.2, i)) continue;
        if (lf) { const v = lf(x + RO[0], z + RO[1]); b.lift = () => v; }
        if (main && (j / step | 0) % 2 === 0) tree(b, RM, x, z, 6.5 + r() * 3, r, s < 10300 ? 'zelkova' : null, al < 60 ? 0 : 1);
        else if (main) { const M = new T.Matrix4().makeRotationY(-Math.atan2(u[1], u[0])).setPosition(x, 0, z).premultiply(RM); b.cyl('metal', M, 0, 4.4, 0, 0.07, 0.11, 8.8, '#a9afb3', 8); b.box('metal', M, 0, 8.75, -k * 1.2, 0.1, 0.09, 2.5, '#a9afb3', { all: 1 }); b.box('lamp', M, 0, 8.68, -k * 2.1, 0.24, 0.06, 0.8, '#fff', { all: 1 }); b.flat('pool', M, 0, 0.06, -k * 2.6, 19, 15, '#fff', 0, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
        else { const M = new T.Matrix4().makeRotationY(-Math.atan2(u[1], u[0])).setPosition(x, 0, z).premultiply(RM); b.cyl('plain', M, 0, 5, 0, 0.13, 0.19, 10, '#a09c94', 8); b.box('metal', M, 0, 9.3, 0, 0.1, 0.1, 1.8, '#6d6f71', { all: 1 }); if (r() < 0.4) b.cyl('metal', M, 0.35, 7.6, 0, 0.26, 0.26, 0.8, '#a9adb0', 9); const n = Math.min(P.length - 1, j + step); if (n < P.length - 2) for (const f of [-0.7, 0, 0.7]) { const e = P[n], ex = e[0] - u[1] * k * o, ez = e[1] + u[0] * k * o, A = [x - u[1] * f, z + u[0] * f], B = [ex - u[1] * f, ez + u[0] * f]; for (const y of [0, 0.03]) b.quad('metal', RM, y ? [[A[0], 9.4, A[1]], [B[0], 9.4, B[1]], [B[0], 9.43, B[1]], [A[0], 9.43, A[1]]] : [[B[0], 9.4, B[1]], [A[0], 9.4, A[1]], [A[0], 9.43, A[1]], [B[0], 9.43, B[1]]], '#1c1c1c'); } }
        b.lift = lf;
      }
    }
    b.lift = null;
  }
  const SLOPES = [[HILL[0], HILL[3]], [DALE[0], DALE[3]]];
  function town(b, grp, r, ci) {
    const D = byChunk.get(ci); if (!D) return; const mid = ci * CH + CH / 2, sl = SLOPES.some(([p, q]) => mid > p - 320 && mid < q + 320), lf = sl ? (x, z) => terrainY(projS(x - RO[0], z - RO[1], mid)[0]) : null;
    b.woods = true; D.cells.forEach(c => landCell(b, c, r, lf)); b.woods = false; D.roads.forEach(R => townRoad(b, R, r, lf)); D.b.forEach(([a, i]) => townBuilding(b, grp, a, i, r, sl));
    ARENA.forEach(a => { if (Math.floor(a[4] / CH) === ci) arena(b, grp, a); });
    // 線路を平面で横切る道路
    const hit = []; XE.forEach(([s, w, sk]) => { if (Math.floor(s / CH) !== ci || isStreet(s) || s > TRACK_END || deckY(s) > 0.4 || hit.some(h => Math.abs(h - s) < 5)) return; hit.push(s);
      const M = frame(s, 0, 0, true), W = w / 2 + 0.5, sh = clamp(sk, -0.8, 0.8), Q = (z0, z1, y0, y1) => b.quad('asphalt', M, [[-W + sh * z1, y1, z1], [W + sh * z1, y1, z1], [W + sh * z0, y0, z0], [-W + sh * z0, y0, z0]], '#fff', undefined, true); Q(-4, 4, 0.19, 0.19); Q(4, 7, 0.19, 0.0); Q(-7, -4, 0, 0.19);
      for (const k of [-1, 1]) { b.flat('paint', M, -k * W / 2 + sh * k * 5, 0.2, k * 5, W - 0.6, 0.4, WHITE); if (!signals.some(g => Math.abs(g.s - s) < 16)) { b.cyl('metal', M, k * (W + 0.8), 1.5, k * 4.9, 0.05, 0.05, 3, '#c9cccd', 6); b.box('plain', M, k * (W + 0.8), 2.7, k * 4.9, 0.75, 0.75, 0.05, '#f2c21a', { all: 1 }); } } });
    if (Math.floor(TRACK_END / CH) === ci) { // 線路の終わり：車止めと、その先の中央分離帯
      const M = frame(TRACK_END, 0, 0, true); for (const l of [LANE_LRT_MAIN, LANE_LRT_OPP]) { b.box('plain', M, 0.6, 0.55, l, 0.5, 1.1, 2.2, '#c94a2f'); b.box('plain', M, 0.33, 0.75, l, 0.05, 0.25, 2.2, '#f4f4f4'); }
      const g = new T.Group(); g.userData.own = grp.userData.own; g.applyMatrix4(M); grp.add(g); bigSign(g, '線路はここまで', 2.6, 0.6, 1.6, 1.7, 0, -Math.PI / 2, '#f7c600', '#17181b');
    }
  }

  // --- 清原中央通りなど、線路のわきの道路を流れる車 ---
  const flow2 = { group: new T.Group(), cars: [] };
  {
    scene.add(flow2.group); const L3 = E.FL.map(a => fine(unpack(a), 8)), lanes = [];
    const mk = (Q, off) => { let d = 0; const D = Q.map((p, i) => i ? d += Math.hypot(p[0] - Q[i - 1][0], p[1] - Q[i - 1][1]) : 0), st = []; signals.forEach(g => { if (!g.side) return; let m = 40, at = 0; Q.forEach((p, i) => { const q = sampleRoute(g.s), h = Math.hypot(p[0] + RO[0] - q.x, p[1] + RO[1] - q.z); if (h < m) { m = h; at = D[i]; } }); if (m < 40) st.push([at - 13, g]); }); lanes.push({ P: Q, D, L: d, off, st }); };
    mk(L3[0], -1.9); mk(L3[0].slice().reverse(), -1.9); for (const o of [-1.9, 1.9]) { mk(L3[1].slice().reverse(), o); mk(L3[2], o); }
    lanes.forEach((l, li) => { const n = l.L > 1000 ? 6 : 5; for (let i = 0; i < n; i++) { let g = new T.Group(); const b = new Batch(), k = (i * 5 + li * 3) % 11, fl = FLEET && k !== 4 && k !== 7; if (fl) g = FLEET.add(k === 9 ? 'Bus' : 'Car_' + CARK[k % 7], k === 9 ? '#1f7a4a' : CARCOL[(i * 3 + li) % 12], flow2.group); else if (k === 4) truckInto(b, ID, '#e9ebeb', 6); else if (k === 7) truckInto(b, ID, '#2f6ea3', 3.6); else if (k === 9) busInto(b, ID, 1); else carInto(b, ID, CARCOL[(i * 3 + li) % 12], CARK[k % 7], 1); if (!fl) { b.build(g); flow2.group.add(g); } g.rotation.order = 'YZX'; flow2.cars.push({ g, l, d: (i + 0.17 * li) * l.L / n % l.L, v: 11, max: 11 + (k % 4), h: k === 4 || k === 9 ? 5.6 : k === 7 ? 3.6 : 2.4 }); } });
  }
  function updateFlow2(dt, s) {
    flow2.group.visible = s > 6500 && s < 10700; if (!flow2.group.visible) return;
    flow2.cars.forEach(c => {
      const l = c.l; let lim = 99; l.st.forEach(([at, g]) => { if (g.isRed || g.isYellow) { const d = at - c.h - c.d; if (d > -1.5 && d < 60) lim = Math.min(lim, d); } });
      flow2.cars.forEach(o => { if (o === c || o.l !== l) return; const d = o.d - c.d - o.h - c.h - 1.8; if (d > -6 && o.d > c.d && d < 45) lim = Math.min(lim, d); });
      const want = lim < 60 ? Math.min(c.max, Math.sqrt(Math.max(0, lim) * 5)) : c.max; c.v += clamp(want - c.v, -7 * dt, 2 * dt); if (lim <= 0.2) c.v = 0;
      c.d += c.v * dt; if (c.d > l.L && !flow2.cars.some(o => o !== c && o.l === l && o.d < 14)) c.d = 0;
      const [x, z, ux, uz] = flowAt(l, c.d); c.g.position.set(RO[0] + x - uz * l.off, 0.01, RO[1] + z + ux * l.off); c.g.rotation.y = -Math.atan2(uz, ux);
    });
  }

  // --- 峰町交差点：国道4号を流れる車と信号 ---
  const mine = { group: new T.Group(), cars: [], a: {}, b: {} };
  {
    const G = mine.group; G.applyMatrix4(frame(OVER.c, 0, 0, true)); worldGroup.add(G);
    for (const o of [mine.a, mine.b]) for (const c of 'gyr') o[c] = lampMat();
    const sb = new Batch();
    for (let i = 0; i < 4; i++) { // a=国道4号, b=鬼怒通りの側道
      const M = new T.Matrix4().makeRotationY(i * Math.PI / 2).multiply(new T.Matrix4().makeTranslation(i % 2 ? 14.5 : 13.6, 0, i % 2 ? -13.2 : -14.2)), o = i % 2 ? mine.a : mine.b;
      sb.cyl('metal', M, 0, 3, 0, 0.09, 0.13, 6, POLE, 9); sb.box('metal', M, 0, 5.6, 1.5, 0.1, 0.1, 3, POLE, { all: 1 }); sb.box('metal', M, 0, 5.2, 2.6, 0.24, 0.48, 1.5, '#d8dadb', { all: 1 });
      [...'gyr'].forEach((c, j) => { const q = new T.Mesh(lensG, o[c]); q.position.set(-0.14, 5.2, 2.13 + j * 0.47); q.applyMatrix4(M); G.add(q); });
    }
    sb.build(G);
    for (let i = 0; i < 14; i++) {
      let g = new T.Group(); const b = new Batch(), d = i % 2 ? 1 : -1, fl = FLEET && i % 6 !== 4; if (fl) g = FLEET.add('Car_' + CARK[carNo++ % 7], CARCOL[(i * 5) % 12], G); else if (i % 6 === 4) truckInto(b, ID, '#e9ebeb', 3.6); else carStatic(b, ID, CARCOL[(i * 5) % 12]);
      if (!fl) { b.build(g); G.add(g); } g.rotation.y = -d * Math.PI / 2; mine.cars.push({ g, d, x: d * (3.4 + ((i >> 1) % 2) * 5.1), z: -240 + i * 34, v: 12 });
    }
  }
  // 国道が青の時間と側道が青の時間（全赤をはさんで交代）
  const minePhase = t => { const q = t % 46; return { a: q < 22 ? 'g' : q < 25 ? 'y' : 'r', b: q >= 27 && q < 41 ? 'g' : q >= 41 && q < 44 ? 'y' : 'r' }; };
  function updateMine(t, dt, s) {
    mine.group.visible = Math.abs(s - OVER.c) < 700; if (!mine.group.visible) return;
    const P = minePhase(t); for (const k of 'ab') for (const c of 'gyr') mine[k][c].color.copy(P[k] === c ? lampOn[c] : lampOff[c]);
    mine.cars.forEach(c => {
      let lim = 99; const p = c.z * c.d;
      if (P.a !== 'g') { const d = -21 - p; if (d > -1.5 && d < 60) lim = d; }
      mine.cars.forEach(o => { if (o === c || o.x !== c.x) return; const d = o.z * c.d - p - 6.4; if (d > -5 && d < 50) lim = Math.min(lim, d); });
      const want = lim < 60 ? Math.min(13, Math.sqrt(Math.max(0, lim) * 5)) : 13; c.v += clamp(want - c.v, -6 * dt, 2 * dt); if (lim <= 0.2) c.v = 0;
      c.z += c.d * c.v * dt; if (c.z * c.d > 262 && !mine.cars.some(o => o !== c && o.x === c.x && o.z * c.d < -250)) c.z = -c.d * 262;
      c.g.position.set(c.x, 0.02, c.z);
    });
  }

  // =========================================================================
  // 7. 空・光・ミニマップ
  // =========================================================================
  await BOOT.step(0.69, '空と光を準備中');
  const pmrem = new T.PMREMGenerator(renderer);
  const envMaps = {}, skies = {};
  const skyDomeMat = new T.MeshBasicMaterial({ side: T.BackSide, fog: false, depthWrite: false, toneMapped: false });
  const skyDome = addMesh(new T.SphereGeometry(1500, 48, 24), skyDomeMat, 0, 0, 0, scene, false); skyDome.renderOrder = -1; skyDome.receiveShadow = false;
  const hemiLight = new T.HemisphereLight(0xffffff, 0x888888, 1); scene.add(hemiLight);
  const keyLight = new T.DirectionalLight(0xffffff, 3); keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048); keyLight.shadow.bias = -0.0004; keyLight.shadow.normalBias = 0.06;
  Object.assign(keyLight.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 10, far: 330 });
  scene.add(keyLight, keyLight.target);
  const ENV = {
    day:    { sky: [['0', '#2a6cb8'], ['.25', '#5b9ad6'], ['.42', '#a5cbe8'], ['.5', '#d9e6ec'], ['1', '#a9b39f']], fog: '#c4d8e6', near: 200, far: 1150, sun: [0.52, 0.72, 0.46], key: '#fff1d6', ki: 4.9, hs: '#d3e4f6', hg: '#9c968a', hi: 1.45, expo: 0.93, win: 0, lamp: 0.05, pool: 0, sign: 0.05, st: 0.25, wet: 0, bth: 2.8, bloom: 0.09, sat: 1.10, con: 0.16, tint: [1.0, 1.0, 1.0] },
    rain:   { sky: [['0', '#1f3560'], ['.2', '#3d5d94'], ['.34', '#7590ba'], ['.43', '#b9b3c4'], ['.475', '#f0bd9c'], ['.5', '#ffdcb0'], ['1', '#454b58']], fog: '#8c97b4', near: 60, far: 760, sun: [-0.84, 0.30, 0.40], key: '#ffbe8e', ki: 2.1, hs: '#94b0ea', hg: '#4c5264', hi: 1.45, expo: 1.04, win: 0.72, lamp: 5.5, pool: 0.55, sign: 0.9, st: 0.6, wet: 1, bth: 1.7, bloom: 0.24, sat: 1.18, con: 0.20, tint: [1.0, 0.995, 1.015] },
    sunset: { sky: [['0', '#27406f'], ['.22', '#5d6590'], ['.38', '#c78a7c'], ['.46', '#f2ae70'], ['.5', '#ffd59a'], ['1', '#5d5248']], fog: '#d79a76', near: 120, far: 900, sun: [-0.86, 0.36, 0.36], key: '#ffa763', ki: 4.2, hs: '#a9b4dc', hg: '#6a5648', hi: 0.98, expo: 0.98, win: 0.55, lamp: 1.6, pool: 0.35, sign: 0.45, st: 0.5, wet: 0, bth: 2.1, bloom: 0.20, sat: 1.12, con: 0.16, tint: [1.02, 1.0, 0.98] },
    night:  { sky: [['0', '#050914'], ['.32', '#0c1730'], ['.46', '#1d2b48'], ['.5', '#33405c'], ['1', '#0c1018']], fog: '#1a2338', near: 70, far: 750, sun: [0.4, 0.75, 0.5], key: '#9ab4ff', ki: 1.5, hs: '#8296c4', hg: '#6d6358', hi: 1.7, expo: 1.2, win: 1.05, lamp: 4.2, pool: 0.75, sign: 0.9, st: 0.9, wet: 0, bth: 1.3, bloom: 0.32, sat: 0.78, con: 0.10, tint: [1.02, 1.0, 0.99] }
  };
  function buildSky(mode) {
    const E = ENV[mode], WD = 2048, H = 1024, [c, x] = makeCanvas(WD, H), r = rng(mode.length * 9);
    const g = x.createLinearGradient(0, 0, 0, H); E.sky.forEach(([o, k]) => g.addColorStop(+o, k)); x.fillStyle = g; x.fillRect(0, 0, WD, H);
    const [sx, sy, sz] = new T.Vector3(...E.sun).normalize().toArray(), U = ((Math.atan2(sz, -sx) / (2 * Math.PI)) + 1) % 1 * WD, Vv = Math.acos(sy) / Math.PI * H;
    const glow = (rad, stops) => { for (const o of [-WD, 0, WD]) { const q = x.createRadialGradient(U + o, Vv, 0, U + o, Vv, rad); stops.forEach(([p, k]) => q.addColorStop(p, k)); x.fillStyle = q; x.fillRect(U + o - rad, Vv - rad, rad * 2, rad * 2); } };
    if (mode === 'night') {
      for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.7})`; const q = 0.6 + r() * 1.3; x.fillRect(r() * WD, r() * H * 0.44, q, q); }
      glow(110, [[0, 'rgba(200,215,255,.5)'], [1, 'rgba(120,150,255,0)']]); x.fillStyle = '#f5f3e4'; x.beginPath(); x.arc(U, Vv, 11, 0, 7); x.fill();
    } else {
      glow(mode === 'day' ? 300 : 520, mode === 'day' ? [[0, 'rgba(255,255,255,1)'], [0.05, 'rgba(255,252,238,.95)'], [0.16, 'rgba(255,250,230,.4)'], [1, 'rgba(255,255,255,0)']] : [[0, 'rgba(255,246,214,1)'], [0.05, 'rgba(255,226,160,.95)'], [0.3, 'rgba(255,170,96,.42)'], [1, 'rgba(255,140,80,0)']]);
    }
    // 積雲：小さな塊を重ねて上面を明るく、底を暗く
    const lit = { day: ['255,255,255', '178,194,210'], sunset: ['255,206,166', '136,96,116'], night: ['58,72,104', '24,32,52'], rain: ['255,214,196', '98,110,146'] }[mode];
    for (let k = 0; k < 34; k++) {
      const X = r() * WD, Y = H * (0.24 + r() * 0.215), sc = (0.5 - Y / H) * 4.2 + 0.22, n = 16 + (r() * 20 | 0);
      for (const [cc, dy, a] of [[lit[1], 9, 0.13], [lit[0], 0, 0.20]]) for (let i = 0; i < n; i++) {
        const u = (i / n - 0.5) * 2, bx = X + u * 135 * sc, by = Y + dy * sc - (1 - u * u) * 26 * sc * ((i * 7 % 5) / 5), q = (18 + (i * 13 % 7) * 5) * sc * (1.1 - Math.abs(u) * 0.6);
        for (const o of [-WD, 0, WD]) { if (bx + o < -q || bx + o > WD + q) continue; const f = x.createRadialGradient(bx + o, by, 0, bx + o, by, q); f.addColorStop(0, `rgba(${cc},${a * 1.8})`); f.addColorStop(0.55, `rgba(${cc},${a})`); f.addColorStop(1, `rgba(${cc},0)`); x.fillStyle = f; x.save(); x.translate(0, by); x.scale(1, 0.55); x.translate(0, -by); x.fillRect(bx + o - q, by - q, q * 2, q * 2); x.restore(); }
      }
    }
    // 四方の低い山並み（北西の日光連山は別の板 ranges に描く）
    const ridge = (h, k) => { x.beginPath(); x.moveTo(0, H * 0.52); for (let i = 0; i <= WD; i += 4) x.lineTo(i, H * 0.5 - h(i / WD)); x.lineTo(WD, H * 0.52); x.fill(k); };
    const wob = u => Math.sin(u * 81.7) * 2.2 + Math.sin(u * 188.5) * 1.3 + Math.sin(u * 402) * 0.8, gs = (u, m, w) => Math.exp(-(((u - m) / w) ** 2));
    x.fillStyle = { day: 'rgba(112,138,140,.75)', sunset: 'rgba(84,66,78,.85)', night: 'rgba(13,18,30,1)', rain: 'rgba(150,140,164,.75)' }[mode];
    ridge(u => Math.max(0, 4 + wob(u * 2) * 0.8 + 5 * gs(u, 0.8, 0.12) + 4 * gs(u, 0.45, 0.1)));
    return toTex(c, false);
  }
  // 日光連山・男体山：北西の地平に立つ帯。層ごとに空気の色へ溶かし、尾根と沢の陰影を付ける
  const RANGE_R = 1390, RU = [0.655, 1.055], RH = 9.4 * Math.PI / 180, RB = -0.55 * Math.PI / 180, rangeTex = {};
  const RANGE_C = { day: { near: [78, 108, 104], far: [104, 134, 166], haze: [200, 217, 228], sun: 1 }, rain: { near: [58, 62, 92], far: [92, 92, 132], haze: [178, 166, 182], sun: -1 }, sunset: { near: [74, 58, 74], far: [124, 92, 118], haze: [224, 166, 126], sun: -1 }, night: { near: [9, 14, 27], far: [17, 25, 46], haze: [40, 53, 80], sun: 1 } };
  function paintRange(mode) {
    const w = 3072, h = 200, [c, x] = makeCanvas(w, h), im = x.createImageData(w, h), D = im.data, K = RANGE_C[mode];
    const hsh = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
    const n1 = (p, s) => { const i = Math.floor(p), f = p - i, q = f * f * (3 - 2 * f); return hsh(i, s) * (1 - q) + hsh(i + 1, s) * q; };
    const fb = (p, s) => n1(p, s) * 0.5 + n1(p * 2.1, s + 1) * 0.27 + n1(p * 4.3, s + 2) * 0.15 + n1(p * 9.1, s + 3) * 0.08;
    const cone = (u, m, l, r, e = 1.2) => Math.pow(Math.max(0, 1 - Math.abs(u - m) / (u < m ? l : r)), e), bump = (u, m, q) => Math.exp(-(((u - m) / q) ** 2));
    // 仰角[度]：奥=白根・太郎・高原山、中=男体山（端正な円錐）と女峰・赤薙の連なり、手前=前日光と低い丘
    const L = [
      { t: 0, f: u => 1.5 * bump(u, 0.925, 0.035) + 1.7 * bump(u, 0.80, 0.03) + 1.3 * bump(u, 0.735, 0.04) + 0.9 + (fb(u * 95, 1) - 0.5) * 1.1 },
      { t: 0.3, f: u => Math.max(5.6 * cone(u, 0.872, 0.052, 0.050, 1.18), 4.5 * cone(u, 0.836, 0.055, 0.03, 0.95) + (fb(u * 160, 5) - 0.5) * 0.9 * bump(u, 0.83, 0.03), 3.2 * cone(u, 0.914, 0.03, 0.05, 1.0)) + (fb(u * 210, 7) - 0.5) * 0.42 },
      { t: 0.68, f: u => 1.35 + 0.75 * Math.sin(u * 44) * Math.sin(u * 17 + 1) + (fb(u * 120, 11) - 0.5) * 1.3 },
      { t: 1, f: u => 0.55 + (fb(u * 150, 17) - 0.5) * 0.9 }
    ];
    const tb = RB * 57.2958, th = RH * 57.2958;
    for (let i = 0; i < w; i++) {
      const u = RU[0] + (RU[1] - RU[0]) * i / w, e = 0.0007, edge = Math.min(1, Math.min(i, w - i) / 260), H = L.map(l => l.f(u) * edge), S = L.map((l, k) => (l.f(u + e) - l.f(u - e)));
      for (let j = 0; j < h; j++) {
        const y = tb + (th - tb) * (1 - (j + 0.5) / h), o = (j * w + i) * 4; let al = 0;
        for (let k = 0; k < 4; k++) { // 奥から手前へ重ねる（稜線は1画素ぶんだけ背後の層となじませる）
          const dn = H[k] - y, a = clamp(dn * 9, 0, 1); if (a <= 0) continue;
          const l = L[k], g = fb(u * 420 + dn * 0.9 * Math.sign(S[k] || 1), 30 + k * 5) - 0.5, lit = 1 + 0.16 * clamp(S[k] * 1.6, -1, 1) * K.sun + g * (k === 1 ? 0.40 : 0.24) * clamp(dn * 1.4, 0, 1);
          const air = clamp(0.62 * Math.pow(1 - clamp(y / 4.2, 0, 1), 1.7) + (1 - l.t) * 0.10, 0, 0.92), under = al > 0 ? a : 1;
          for (let q = 0; q < 3; q++) { const base = (K.far[q] + (K.near[q] - K.far[q]) * l.t) * lit, v = base + (K.haze[q] - base) * air; D[o + q] = D[o + q] * (1 - under) + v * under; }
          al = al + (1 - al) * a;
        }
        D[o + 3] = 255 * al * clamp((y - tb) / 0.9, 0, 1) * 0.97;
      }
    }
    x.putImageData(im, 0, 0); return toTex(c, false);
  }
  const ranges = (() => {
    const n = 72, p = [], u = [], I = []; for (let i = 0; i <= n; i++) { const q = i / n, a = (RU[0] + (RU[1] - RU[0]) * q) * Math.PI * 2; for (const [e, v] of [[RB, 0], [RH, 1]]) { p.push(-Math.cos(a) * RANGE_R, Math.tan(e) * RANGE_R, Math.sin(a) * RANGE_R); u.push(q, v); } if (i < n) { const k = i * 2; I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); g.setIndex(I);
    const m = new T.Mesh(g, new T.MeshBasicMaterial({ transparent: true, fog: false, toneMapped: false, depthWrite: false, side: T.DoubleSide })); m.frustumCulled = false; m.renderOrder = -1; scene.add(m); return m;
  })();
  // 環境光の元：空のドームに、低いビル群・地面・太陽まわりの明るさを足して車体やガラスへの映り込みを作る
  function envScene(mode, tx) {
    const E = ENV[mode], es = new T.Scene(), r = rng(41), basic = (c, k = 1) => new T.MeshBasicMaterial({ color: col(c).multiplyScalar(k), side: T.DoubleSide }), box = (w, h, d, a, R, m) => { const q = new T.Mesh(new T.BoxGeometry(w, h, d), m); q.position.set(Math.cos(a) * R, h / 2 - 0.35, Math.sin(a) * R); q.lookAt(0, q.position.y, 0); es.add(q); };
    es.add(new T.Mesh(new T.SphereGeometry(20, 32, 20), new T.MeshBasicMaterial({ map: tx, side: T.BackSide })));
    const lum = { day: 0.62, rain: 0.34, sunset: 0.42, night: 0.06 }[mode], glow = { day: 0, rain: 1.5, sunset: 1.0, night: 1.6 }[mode], walls = ['#c9c2b4', '#a9adb0', '#8f7f70', '#d8d5cc', '#7f8b93'];
    for (let i = 0; i < 46; i++) { const a = i / 46 * Math.PI * 2, along = Math.abs(Math.cos(a)); if (along > 0.955) continue; const h = (0.7 + r() * 2.1) * (1 - along * 0.45); box(1.5 + r() * 0.5, h, 0.6, a, 11 + r() * 3, basic(walls[i % 5], lum)); if (glow && i % 2) box(0.9, h * 0.12, 0.05, a, 10.4, basic('#ffcf8a', glow)); }
    const g = new T.Mesh(new T.CircleGeometry(19, 40), basic(E.wet ? '#4a4e57' : '#8d8a82', mode === 'night' ? 0.10 : E.wet ? 0.55 : 0.85)); g.rotation.x = -Math.PI / 2; g.position.y = -0.4; es.add(g);
    if (mode !== 'night') { const q = new T.Mesh(new T.CircleGeometry(mode === 'day' ? 0.9 : 1.5, 24), basic(E.key, { day: 26, rain: 9, sunset: 14 }[mode])); q.position.set(...E.sun).normalize().multiplyScalar(18); q.lookAt(0, 0, 0); es.add(q); }
    return es;
  }
  const dir = new T.Vector3();
  function setEnv(mode) {
    const E = ENV[mode], tx = skies[mode] || (skies[mode] = buildSky(mode));
    skyDomeMat.map = tx; skyDomeMat.needsUpdate = true;
    if (!envMaps[mode]) envMaps[mode] = pmrem.fromScene(envScene(mode, tx), 0.015).texture;
    ranges.material.map = rangeTex[mode] || (rangeTex[mode] = paintRange(mode)); ranges.material.needsUpdate = true;
    scene.environment = envMaps[mode];
    for (const k in MAT) if (MAT[k].envMapIntensity === 1) MAT[k].envMapIntensity = k === 'glass' ? 0.8 : FAC[k] ? 0.35 : 0.22;
    if (!scene.fog) scene.fog = new T.Fog(0xffffff, 1, 2); scene.fog.color.copy(col(E.fog)); scene.fog.near = E.near; scene.fog.far = E.far;
    dir.set(...E.sun).normalize(); keyLight.color.copy(col(E.key)); keyLight.intensity = E.ki;
    hemiLight.color.copy(col(E.hs)); hemiLight.groundColor.copy(col(E.hg)); hemiLight.intensity = E.hi; renderer.toneMappingExposure = E.expo;
    for (const k in FAC) FAC[k].emissiveIntensity = E.win;
    MAT.lamp.emissiveIntensity = E.lamp; MAT.pool.opacity = E.pool; MAT.pool.visible = E.pool > 0; signMat.emissiveIntensity = vSignMat.emissiveIntensity = E.sign;
    cabinLightMat.emissiveIntensity = mode === 'day' ? 0.7 : 1.7;
    WET.uWet.value = E.wet; MAT.plain.roughness = E.wet ? 0.5 : 0.82; MAT.ballast.color.setScalar(E.wet ? 0.6 : 1); MAT.grass.color.setRGB(0.88, 0.84, 0.80).multiplyScalar(E.wet ? 0.8 : 1);
    MAT.rail.roughness = E.wet ? 0.16 : 0.28; MAT.metal.roughness = E.wet ? 0.3 : 0.42; germanPaintMat.envMapIntensity = oppPaintMat.envMapIntensity = E.wet ? 0.75 : 0.55; MAT.gloss.envMapIntensity = E.wet ? 0.8 : 0.6; ground.material.color.copy(col('#eef2df')).multiplyScalar(E.wet ? 0.72 : 1);
    applyLights();
  }
  function applyLights() {
    const on = GAME.lightsOn, m = GAME.env;
    headLedMat.emissiveIntensity = on ? 4.5 : 0.05;
    allCones.forEach(cn => { cn.visible = on && m !== 'day'; cn.material.opacity = m === 'night' ? 0.04 : m === 'rain' ? 0.018 : 0.012; });
    allSpots.forEach(sp => { sp.intensity = on ? (m === 'night' ? 160 : m === 'sunset' ? 30 : m === 'rain' ? 70 : 0) : 0; });
    syncInst(); syncTrain(m);
  }

  const mmCanvas = document.getElementById('minimap');
  const mmCtx = mmCanvas.getContext('2d');
  const mmPts = Array.from({ length: Math.floor(ROUTE_LEN / 50) + 1 }, (_, i) => RP[Math.min(ROUTE_LEN, i * 50)]);

  // =========================================================================
  // 7b. 画質：濡れた路面の映り込み、光のにじみ、陰影、色調、端末に合わせた自動切替
  // =========================================================================
  const WET = { uWet: { value: 0 }, uRefl: { value: null }, uReflM: { value: new T.Matrix4() }, uReflOn: { value: 0 }, uPlane: { value: 0 } };
  const blackTex = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, T.RGBAFormat); blackTex.needsUpdate = true; WET.uRefl.value = blackTex;
  function wetPatch(mat, puddle, refl = 1) {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, WET);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying float vUp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vUp = (modelMatrix * vec4(normal, 0.0)).y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; varying float vUp;
uniform float uWet, uReflOn, uPlane; uniform sampler2D uRefl; uniform mat4 uReflM;
float wH(vec2 p){ p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float wN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wH(i), wH(i + vec2(1., 0.)), f.x), mix(wH(i + vec2(0., 1.)), wH(i + vec2(1., 1.)), f.x), f.y); }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float wUp = uWet * smoothstep(0.6, 0.9, vUp), wPud = 0.0;
if (wUp > 0.0) {
  float n = wN(vWP.xz * 0.23) * 0.62 + wN(vWP.xz * 0.9) * 0.28 + wN(vWP.xz * 4.1) * 0.10;
  wPud = smoothstep(0.53, 0.635, n) * ${puddle.toFixed(2)};
  diffuseColor.rgb *= mix(1.0, mix(0.50, 0.30, wPud), wUp);
  roughnessFactor = mix(roughnessFactor, mix(0.34, 0.05, wPud), wUp);
}`)
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\n radiance *= 1.0 + wUp * (1.0 - uReflOn) * mix(1.6, 3.6, wPud);\n#endif')
        .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `if (wUp * uReflOn > 0.0) {
  float near = 1.0 - smoothstep(0.35, 0.9, abs(vWP.y - uPlane));
  if (near > 0.0) {
    vec4 q = uReflM * vec4(vWP, 1.0); vec2 uv = q.xy / q.w;
    float d = length(cameraPosition - vWP), rough = mix(1.0, 0.12, wPud), sp = rough * 0.062 * smoothstep(1.0, 30.0, d) + rough * 0.012;
    vec2 wob = (vec2(wN(vWP.xz * 9.0), wN(vWP.zx * 9.0 + 7.0)) - 0.5) * mix(0.008, 0.0022, wPud) * clamp(14.0 / d, 0.25, 1.0);
    float j = wH(gl_FragCoord.xy) - 0.5; vec3 c = vec3(0.0); float ws = 0.0;
    for (int i = 0; i < 8; i++) { float k = (float(i) - 3.5 + j) / 4.0, w = exp(-k * k * 1.8); c += min(texture2D(uRefl, clamp(uv + wob + vec2(k * sp * 0.10, k * sp), 0.002, 0.998)).rgb, vec3(2.6)) * w; ws += w; }
    float cs = clamp(dot(normalize(cameraPosition - vWP), vec3(0.0, 1.0, 0.0)), 0.0, 1.0), F = 0.03 + 0.97 * pow(1.0 - cs, 5.0);
    outgoingLight = mix(outgoingLight, c / ws, clamp(F * mix(0.72, 1.0, wPud) + mix(0.07, 0.30, wPud), 0.0, 0.92) * wUp * near * ${refl.toFixed(2)});
  }
}
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`);
    };
    mat.customProgramCacheKey = () => 'wet' + puddle + '_' + refl; mat.needsUpdate = true;
  }
  wetPatch(MAT.asphalt, 1); wetPatch(MAT.bed, 0.8); wetPatch(MAT.paint, 0.25, 0.4); wetPatch(MAT.pave, 0.75); wetPatch(MAT.lot, 0.7);
  const waterU = { value: 0 }, sunU = { value: dir };
  MAT.water.onBeforeCompile = sh => {
    sh.uniforms.uT2 = waterU; sh.uniforms.uSun = sunU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; uniform float uT2; uniform vec3 uSun; vec3 wNrm;
float gH(vec2 p){ p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
vec2 vg(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f); float a = gH(i), b = gH(i + vec2(1, 0)), c = gH(i + vec2(0, 1)), d = gH(i + vec2(1, 1)); return du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec2 p = vWP.xz; float dist = length(cameraPosition - vWP), f1 = 1.0 - smoothstep(25.0, 140.0, dist), f2 = 1.0 - smoothstep(80.0, 420.0, dist);
  mat2 R = mat2(0.80, 0.60, -0.60, 0.80); vec2 fl = vec2(uT2 * 0.35, uT2 * 0.9);
  vec2 g = vg(p * vec2(0.20, 0.13) + fl * 0.25) * 0.05 + (vg(R * p * 0.62 - fl * 0.6) * 0.075 + vg(p * 0.9 + fl) * 0.055) * f2 + vg(R * p * 2.3 + fl * 1.7) * 0.07 * f1;
  wNrm = normalize(vec3(-g.x, 1.0, -g.y)); normal = normalize((viewMatrix * vec4(wNrm, 0.0)).xyz); }`)
      .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `{ vec3 V = normalize(cameraPosition - vWP), Hh = normalize(V + uSun); vec2 c = floor(vWP.xz * 1.6); float tw = gH(c + floor(uT2 * 5.0 + gH(c) * 9.0));
  float spec = pow(max(dot(wNrm, Hh), 0.0), 90.0), wide = pow(max(dot(normalize(vec3(-V.x, V.y * 0.0 + 0.02, -V.z)), normalize(vec3(uSun.x, 0.02, uSun.z))), 0.0), 7.0);
  #if NUM_DIR_LIGHTS > 0
  outgoingLight += directionalLights[0].color * (spec * 0.35 + step(0.965, tw) * wide * 0.55);
  #endif
}
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`);
  };
  MAT.water.customProgramCacheKey = () => 'water'; MAT.water.color = col('#8fa9b4');
  // 窓だけ空を強く映す
  for (const k in FAC) { FAC[k].onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )\n radiance *= 1.0 + 3.2 * (1.0 - smoothstep(0.15, 0.5, roughnessFactor));\n#endif'); }; FAC[k].customProgramCacheKey = () => 'fac'; }

  const gl2 = renderer.capabilities.isWebGL2 && !!(renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float'));
  const fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), fsScene = new T.Scene(), fsQuad = new T.Mesh(new T.PlaneGeometry(2, 2)); fsQuad.frustumCulled = false; fsScene.add(fsQuad);
  const pass = (fragmentShader, uniforms) => new T.ShaderMaterial({ uniforms, fragmentShader, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', depthTest: false, depthWrite: false, toneMapped: false });
  const draw = (mat, rt) => { fsQuad.material = mat; renderer.setRenderTarget(rt); renderer.render(fsScene, fsCam); };
  const U = v => ({ value: v }), px = new T.Vector2();
  const DEPTH = 'uniform sampler2D tD; uniform float uN, uF; float lin(vec2 p){ float z = texture2D(tD, p).x * 2.0 - 1.0; return 2.0 * uN * uF / (uF + uN - z * (uF - uN)); }';
  const P = {
    ao: pass(`varying vec2 vUv; ${DEPTH} uniform vec2 uT, uP;
      vec3 pos(vec2 p){ float z = lin(p); return vec3((p * 2.0 - 1.0) * uP * z, -z); }
      void main(){
        float z = lin(vUv); if (z > 160.0) { gl_FragColor = vec4(1.0); return; }
        vec3 c = pos(vUv), r = pos(vUv + vec2(uT.x, 0.)) - c, l = c - pos(vUv - vec2(uT.x, 0.)), u = pos(vUv + vec2(0., uT.y)) - c, d = c - pos(vUv - vec2(0., uT.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        float R = 1.5, a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832, o = 0.0, rs = min(R / (z * uP.y) * 0.5, 0.16);
        for (int i = 0; i < 12; i++) { float f = (float(i) + 0.5) / 12.0, t = a + float(i) * 2.39996; vec2 q = vUv + vec2(cos(t) * uP.y / uP.x, sin(t)) * rs * sqrt(f); vec3 v = pos(q) - c; float L = length(v); o += max(0.0, dot(n, v) / (L + 1e-4) - 0.10 - z * 0.0012) * (1.0 - smoothstep(R * 0.6, R * 1.6, L)); }
        gl_FragColor = vec4(vec3(mix(clamp(1.0 - o / 12.0 * 2.6, 0.0, 1.0), 1.0, smoothstep(90.0, 160.0, z))), 1.0);
      }`, { tD: U(null), uN: U(0.4), uF: U(1700), uT: U(new T.Vector2()), uP: U(new T.Vector2()) }),
    bright: pass('varying vec2 vUv; uniform sampler2D tC; uniform vec2 uT; uniform float uTh; vec3 s(vec2 o){ vec3 c = min(texture2D(tC, vUv + o * uT).rgb, vec3(12.0)); float l = max(c.r, max(c.g, c.b)); return c * smoothstep(uTh, uTh * 2.0, l) / (1.0 + l * 0.15); } void main(){ gl_FragColor = vec4((s(vec2(-1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1.))) * 0.25, 1.0); }', { tC: U(null), uT: U(new T.Vector2()), uTh: U(1) }),
    down: pass('varying vec2 vUv; uniform sampler2D tC; uniform vec2 uT; void main(){ vec3 c = texture2D(tC, vUv).rgb * 4.0; for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1. : 1., i == 0 || i == 2 ? -1. : 1.); c += texture2D(tC, vUv + o * uT).rgb; } gl_FragColor = vec4(c / 8.0, 1.0); }', { tC: U(null), uT: U(new T.Vector2()) }),
    up: pass('varying vec2 vUv; uniform sampler2D tC, tB; uniform vec2 uT; void main(){ vec3 c = vec3(0.); for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) c += texture2D(tC, vUv + vec2(float(x), float(y)) * uT).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(texture2D(tB, vUv).rgb + c / 16.0 * 0.95, 1.0); }', { tC: U(null), tB: U(null), uT: U(new T.Vector2()) }),
    comp: pass(`varying vec2 vUv; uniform sampler2D tC, tB, tA; uniform vec2 uAT; uniform float uBloom, uAO, uSat, uCon, uExp, uTime; uniform vec3 uTint; ${DEPTH}
      ${T.ShaderChunk.tonemapping_pars_fragment.replace(/toneMappingExposure/g, 'uExp').replace('uniform float uExp;', '')}
      void main(){
        vec3 c = texture2D(tC, vUv).rgb, b = texture2D(tB, vUv).rgb; bool sky = texture2D(tD, vUv).x > 0.99999;
        if (uAO > 0.0 && !sky) { float z = lin(vUv), s = 0.0, w = 0.0; for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) { vec2 q = vUv + (vec2(float(x), float(y)) + 0.5) * uAT; float k = 1.0 / (0.05 + abs(lin(q) - z)); s += texture2D(tA, q).r * k; w += k; } float a = s / w; c *= mix(vec3(1.0), mix(vec3(a), vec3(a * 0.92, a * 0.96, a) , 0.5), uAO * (1.0 - smoothstep(1.2, 3.0, max(c.r, max(c.g, c.b))))); }
        c = sky ? c + b * uBloom * 0.5 : ACESFilmicToneMapping(c + b * uBloom);
        c = clamp(c, 0.0, 1.0); c = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        c *= uTint; float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(l), c, uSat); c = mix(c, c * c * (3.0 - 2.0 * c), uCon);
        vec2 v = vUv - 0.5; c *= 1.0 - dot(v, v) * 0.38;
        c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
        gl_FragColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
      }`, { tC: U(null), tB: U(null), tA: U(null), tD: U(null), uN: U(0.4), uF: U(1700), uAT: U(new T.Vector2()), uBloom: U(0), uAO: U(0), uSat: U(1), uCon: U(0), uExp: U(1), uTime: U(0), uTint: U(new T.Vector3(1, 1, 1)) }),
    fxaa: pass(`varying vec2 vUv; uniform sampler2D tC; uniform vec2 uT;
      void main(){
        vec4 m = texture2D(tC, vUv); float nw = texture2D(tC, vUv - uT).a, ne = texture2D(tC, vUv + vec2(uT.x, -uT.y)).a, sw = texture2D(tC, vUv + vec2(-uT.x, uT.y)).a, se = texture2D(tC, vUv + uT).a;
        float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se)));
        if (hi - lo < max(0.03, hi * 0.11)) { gl_FragColor = vec4(m.rgb, 1.0); return; }
        vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); float q = max((nw + ne + sw + se) * 0.03125, 0.0078125); d = clamp(d / (min(abs(d.x), abs(d.y)) + q), -8.0, 8.0) * uT;
        vec3 a = 0.5 * (texture2D(tC, vUv - d / 6.0).rgb + texture2D(tC, vUv + d / 6.0).rgb), b = a * 0.5 + 0.25 * (texture2D(tC, vUv - d * 0.5).rgb + texture2D(tC, vUv + d * 0.5).rgb); float l = dot(b, vec3(0.299, 0.587, 0.114));
        gl_FragColor = vec4(l < lo || l > hi ? a : b, 1.0);
      }`, { tC: U(null), uT: U(new T.Vector2()) })
  };

  // high=映り込み＋陰影＋にじみ、mid=粗い映り込み＋にじみ、low=仕上げ処理なし
  const QN = { high: '高', mid: '標準', low: '軽' }, Q = { mode: 'auto', tier: 'high', rt: null, acc: 0, n: 0, bad: 0, skip: 3 };
  const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 500;
  try { const v = localStorage.getItem('lrt-quality'); if (QN[v]) Q.mode = v; } catch { /* 保存できない環境 */ }
  const half = (w, h, o = {}) => new T.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), Object.assign({ type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, stencilBuffer: false }, o));
  function sizePost() {
    if (Q.rt) { [Q.rt.main, Q.rt.ldr, Q.rt.ao, Q.rt.refl, ...Q.rt.b, ...Q.rt.u].forEach(r => { if (r) { if (r.depthTexture) r.depthTexture.dispose(); r.dispose(); } }); Q.rt = null; }
    if (Q.tier === 'low') return;
    renderer.getDrawingBufferSize(px); const [w, h] = [px.x, px.y], o = { b: [], u: [] };
    o.main = half(w, h, { depthBuffer: true, depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType) });
    o.ldr = half(w, h, { type: T.UnsignedByteType });
    for (let i = 1; i <= 6; i++) { o.b.push(half(w >> i, h >> i)); if (i < 6) o.u.push(half(w >> i, h >> i)); }
    if (Q.tier === 'high') o.ao = half(w >> 1, h >> 1, { type: T.UnsignedByteType });
    const k = Q.tier === 'high' ? 0.6 : 0.36; o.refl = half(w * k, h * k, { depthBuffer: true }); Q.fr = 0;
    Q.rt = o;
  }
  function applyTier(t) { VIEW = t === 'low' ? 620 : 900;
    if (!gl2) t = 'low';
    Q.tier = t; Q.skip = 1.5; Q.acc = Q.n = Q.bad = 0;
    const vw = viewport.clientWidth || innerWidth, vh = viewport.clientHeight || innerHeight, dpr = window.devicePixelRatio || 1, cap = { high: 3.0e6, mid: 1.3e6, low: 1.0e6 }[t];
    renderer.setPixelRatio(Math.min(t === 'high' ? 2 : dpr, { high: 2, mid: 1.6, low: 1.5 }[t], Math.max(0.7, Math.sqrt(cap / (vw * vh))))); renderer.setSize(vw, vh);
    const sm = { high: 3072, mid: 2048, low: 1024 }[t]; if (keyLight.shadow.mapSize.x !== sm) { keyLight.shadow.mapSize.set(sm, sm); if (keyLight.shadow.map) { keyLight.shadow.map.dispose(); keyLight.shadow.map = null; } }
    renderer.toneMapping = t === 'low' ? T.ACESFilmicToneMapping : T.NoToneMapping;
    WET.uReflOn.value = 0; WET.uRefl.value = blackTex; sizePost();
    const B = document.getElementById('btn-quality'); if (B) B.textContent = '画質 ' + (Q.mode === 'auto' ? '自動' : QN[t]);
  }
  const autoTier = () => phone ? 'mid' : 'high';
  document.getElementById('btn-quality').addEventListener('click', () => {
    const o = ['auto', 'high', 'mid', 'low']; Q.mode = o[(o.indexOf(Q.mode) + 1) % 4]; try { localStorage.setItem('lrt-quality', Q.mode); } catch { /* 保存できない環境 */ }
    applyTier(Q.mode === 'auto' ? autoTier() : Q.mode);
  });
  // 自動：約2秒ごとの平均が続けて27fpsを下回ったら一段下げる
  function watchFps() {
    const now = performance.now(), dt = Math.min(1, (now - (Q.last || now)) / 1000); Q.last = now;
    if (Q.mode !== 'auto' || Q.tier === 'low' || document.hidden) return; if ((Q.skip -= dt) > 0) return;
    Q.acc += dt; Q.n++; if (Q.acc < 2) return; Q.bad = Q.n / Q.acc < 27 ? Q.bad + 1 : 0; Q.acc = Q.n = 0; if (Q.bad >= 2) applyTier(Q.tier === 'high' ? 'mid' : 'low');
  }

  const vCam = new T.PerspectiveCamera(); vCam.matrixAutoUpdate = true;
  const _p = new T.Vector3(), _t = new T.Vector3(), _pl = new T.Plane(), _c4 = new T.Vector4(), _q4 = new T.Vector4();
  function renderReflection(y, FS) {
    if (camera.position.y - y < 0.15) return false;
    camera.updateMatrixWorld(); camera.getWorldDirection(_t); _t.multiplyScalar(20).add(camera.position); _p.copy(camera.position);
    _p.y = 2 * y - _p.y; _t.y = 2 * y - _t.y; vCam.position.copy(_p); vCam.up.set(0, -1, 0); vCam.lookAt(_t); vCam.near = camera.near; vCam.far = camera.far; vCam.updateMatrixWorld(); vCam.matrixWorldInverse.copy(vCam.matrixWorld).invert(); vCam.projectionMatrix.copy(camera.projectionMatrix);
    WET.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vCam.projectionMatrix).multiply(vCam.matrixWorldInverse);
    // 路面より下を切る斜めの近クリップ面
    _pl.setFromNormalAndCoplanarPoint(_t.set(0, 1, 0), _p.set(0, y + 0.04, 0)).applyMatrix4(vCam.matrixWorldInverse); _c4.set(_pl.normal.x, _pl.normal.y, _pl.normal.z, _pl.constant);
    const m = vCam.projectionMatrix.elements; _q4.set((Math.sign(_c4.x) + m[8]) / m[0], (Math.sign(_c4.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]); _c4.multiplyScalar(2 / _c4.dot(_q4)); m[2] = _c4.x; m[6] = _c4.y; m[10] = _c4.z + 1; m[14] = _c4.w; vCam.projectionMatrixInverse.copy(vCam.projectionMatrix).invert();
    const c = Math.floor(FS / CH), hid = []; for (const [i, g] of chunks) if (Math.abs(i - c) > (Q.tier === 'high' ? 1 : 0) && g.visible) { g.visible = false; hid.push(g); }
    const pv = MAT.pool.visible; MAT.pool.visible = false; ground.visible = false; WET.uRefl.value = blackTex; WET.uReflOn.value = 0;
    renderer.setRenderTarget(Q.rt.refl); renderer.render(scene, vCam);
    hid.forEach(g => { g.visible = true; }); MAT.pool.visible = pv; ground.visible = true; WET.uRefl.value = Q.rt.refl.texture; WET.uReflOn.value = 1; return true;
  }
  function renderFrame(t, FS, y) {
    watchFps();
    const inCab = GAME.camMode === 'cab' && !WALK.on; allCones.forEach(cn => { cn.material.visible = !inCab; });
    if (Q.tier === 'low') { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
    const o = Q.rt, E = ENV[GAME.env], w = o.main.width, h = o.main.height; let did = false; WET.uPlane.value = y;
    // 標準画質の映り込みは2フレームに1回だけ描き直す
    if (o.refl && WET.uWet.value > 0) { if (Q.tier === 'mid' && (Q.fr = (Q.fr || 0) + 1) % 2 === 0 && WET.uReflOn.value) did = 'kept'; else did = renderReflection(y, FS); } if (!did) { WET.uReflOn.value = 0; WET.uRefl.value = blackTex; }
    if (did === true) renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(o.main); renderer.render(scene, camera); renderer.shadowMap.autoUpdate = true;
    if (o.ao) { const u = P.ao.uniforms; u.tD.value = o.main.depthTexture; u.uT.value.set(2 / w, 2 / h); const ty = Math.tan(camera.fov * Math.PI / 360); u.uP.value.set(ty * camera.aspect, ty); draw(P.ao, o.ao); }
    { const u = P.bright.uniforms; u.tC.value = o.main.texture; u.uT.value.set(1 / w, 1 / h); u.uTh.value = E.bth; draw(P.bright, o.b[0]); }
    for (let i = 1; i < 6; i++) { P.down.uniforms.tC.value = o.b[i - 1].texture; P.down.uniforms.uT.value.set(1 / o.b[i - 1].width, 1 / o.b[i - 1].height); draw(P.down, o.b[i]); }
    for (let i = 4; i >= 0; i--) { const s = i === 4 ? o.b[5] : o.u[i + 1], u = P.up.uniforms; u.tC.value = s.texture; u.tB.value = o.b[i].texture; u.uT.value.set(1 / s.width, 1 / s.height); draw(P.up, o.u[i]); }
    { const u = P.comp.uniforms; u.tC.value = o.main.texture; u.tB.value = o.u[0].texture; u.tA.value = o.ao ? o.ao.texture : blackTex; u.tD.value = o.main.depthTexture; u.uAT.value.set(2 / w, 2 / h); u.uBloom.value = E.bloom; u.uAO.value = o.ao ? 0.85 : 0; u.uSat.value = E.sat; u.uCon.value = E.con; u.uExp.value = renderer.toneMappingExposure; u.uTime.value = (t * 60 | 0) % 97; u.uTint.value.set(...E.tint); draw(P.comp, o.ldr); }
    P.fxaa.uniforms.tC.value = o.ldr.texture; P.fxaa.uniforms.uT.value.set(1 / w, 1 / h); draw(P.fxaa, null);
  }

  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  mmPts.forEach(p => { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z; });
  function toMM(x, z) {
    const pad = 18;
    const sx = (mmCanvas.width - pad * 2) / (maxX - minX || 1);
    const sz = (mmCanvas.height - pad * 2) / (maxZ - minZ || 1);
    const sc = Math.min(sx, sz);
    const ox = (mmCanvas.width - (maxX - minX) * sc) / 2;
    const oz = (mmCanvas.height - (maxZ - minZ) * sc) / 2;
    return [ox + (x - minX) * sc, oz + (z - minZ) * sc];
  }
  function drawMinimap(heroPt, oppPt, targetIdx) {
    mmCtx.clearRect(0, 0, mmCanvas.width, mmCanvas.height);
    // Real track polyline
    mmCtx.strokeStyle = 'rgba(255,255,255,0.45)'; mmCtx.lineWidth = 4; mmCtx.lineCap = 'round';
    mmCtx.beginPath();
    mmPts.forEach((p, i) => { const [mx, my] = toMM(p.x, p.z); if (i === 0) mmCtx.moveTo(mx, my); else mmCtx.lineTo(mx, my); });
    mmCtx.stroke();
    // 19 real station dots
    STATIONS.forEach((st, idx) => {
      const sp = sampleRoute(st.s, 0);
      const [mx, my] = toMM(sp.x, sp.z);
      mmCtx.fillStyle = idx === targetIdx ? '#22ff88' : '#f4c400';
      mmCtx.beginPath(); mmCtx.arc(mx, my, idx === targetIdx ? 6.5 : 3.5, 0, Math.PI * 2); mmCtx.fill();
    });
    LIMIT_ZONES.forEach(z => { const q = sampleRoute((z.s0 + z.s1) / 2), [mx, my] = toMM(q.x, q.z); mmCtx.strokeStyle = '#ff6b5e'; mmCtx.lineWidth = 3; mmCtx.beginPath(); mmCtx.arc(mx, my, 7, 0, Math.PI * 2); mmCtx.stroke(); });
    // Oncoming train dot
    const [ox, oy] = toMM(oppPt.x, oppPt.z);
    mmCtx.fillStyle = '#38bdf8'; mmCtx.beginPath(); mmCtx.arc(ox, oy, 5, 0, Math.PI * 2); mmCtx.fill();
    // Hero train dot
    const [hx, hy] = toMM(heroPt.x, heroPt.z);
    mmCtx.fillStyle = '#ffffff'; mmCtx.beginPath(); mmCtx.arc(hx, hy, 7, 0, Math.PI * 2); mmCtx.fill();
    mmCtx.strokeStyle = '#ef4444'; mmCtx.lineWidth = 2.5; mmCtx.stroke();
  }

  // =========================================================================
  // 8. TWO-HANDLE DRIVING GAME ENGINE (SEPARATE MASCON + BRAKE LEVERS!)
  // =========================================================================
  const GAME = {
    env: 'rain',
    sHero: STATIONS[0].s,
    sOpp: STATIONS[0].s + 700,
    dir: 1,         // +1 = bound for 19 芳賀・高根沢工業団地, -1 = bound for 01 宇都宮駅東口
    speed: 0,       // world units/sec
    pwr: 0,         // Mascon handle: 0(N), 1(P1), 2(P2), 3(P3), 4(P4)
    brk: 2,         // Brake handle:  0(緩解), 1(B1), 2(B2), 3(B3), 4(B4), 5(EB)
    score: 0,
    targetIdx: 1,
    doorsOpen: false,
    doorProg: 0,
    lightsOn: true,
    camMode: 'chase',
    phase: 'READY',
    boardTimer: 0,
    atsLocked: false,
    over: false,   // 曲線で制限超過 → ATS速度照査ブレーキ
    approach: { maxBrk: 0, abruptOps: 0, creepTime: 0, active: false }
  };
  function resetApproach() {
    GAME.approach = { maxBrk: 0, abruptOps: 0, creepTime: 0, active: false };
  }

  const MAX_SPEED = 40 / 3.6; // 営業最高速度 40km/h
  const notchRead = document.getElementById('notch-readout');
  const handleKnob = document.getElementById('handle-knob');
  const handleTrack = document.getElementById('handle-track');
  const fbEl = document.getElementById('feedback');
  let fbTimer = null;

  function showBanner(title, sub, col = '#f4c400', gridRows = null, dur = 2800) {
    document.getElementById('fb-title').textContent = title;
    document.getElementById('fb-title').style.color = col;
    document.getElementById('fb-sub').textContent = sub;
    const gEl = document.getElementById('fb-grid');
    if (gridRows && gridRows.length) {
      gEl.innerHTML = gridRows.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
      gEl.style.display = 'grid';
    } else {
      gEl.style.display = 'none';
    }
    fbEl.style.borderColor = col; fbEl.classList.add('show');
    clearTimeout(fbTimer); fbTimer = setTimeout(() => fbEl.classList.remove('show'), dur);
  }

  // Unified notch value: -5=EB, -4=B4, -3=B3, -2=B2, -1=B1, 0=N, +1=P1, +2=P2, +3=P3, +4=P4
  function getNotch() { return GAME.brk > 0 ? -GAME.brk : GAME.pwr; }

  function updateLeversUI() {
    const n = getNotch();
    notchRead.textContent = n === 0 ? 'N' : (n === -5 ? 'EB' : (n < 0 ? 'B' + (-n) : 'P' + n));
    notchRead.className = 'lever-readout' + (n === -5 ? ' eb' : (n < 0 ? ' brk' : (n > 0 ? ' pwr' : '')));
    // Top (6%) = EB (-5), Center (55.5%) = N (0), Bottom (94%) = P4 (+4)
    const frac = (n + 5) / 9;
    handleKnob.style.top = (6 + frac * 88) + '%';
    handleKnob.classList.toggle('active', n !== 0 && n !== -5);
    handleKnob.classList.toggle('eb', n === -5);
  }

  function setNotch(raw) {
    ensureAudio();
    const next = clamp(Math.round(raw), -5, 4);
    const prev = getNotch();
    if (GAME.atsLocked && next > -5 && GAME.speed > 0.05) {
      showBanner('ATS作動中', '完全停車後に解除されます', '#ef4444'); return;
    }
    if (GAME.doorsOpen && next > 0) {
      showBanner('ドア確認', 'ドアを閉めてから発車！', '#ef4444'); return;
    }
    if (GAME.approach.active && Math.abs(next - prev) >= 2) GAME.approach.abruptOps++;
    if (next < 0) {
      GAME.pwr = 0; GAME.brk = -next;
      if (GAME.approach.active && GAME.brk > GAME.approach.maxBrk) GAME.approach.maxBrk = GAME.brk;
    } else {
      GAME.brk = 0; GAME.pwr = next;
    }
    updateLeversUI();
  }
  function setBrake(v) { setNotch(-clamp(Math.round(v), 0, 5)); }

  // Drag anywhere along the single continuous vertical track (Top=EB, Middle=N, Bottom=P4)
  {
    let active = false;
    const applyFromY = clientY => {
      const r = handleTrack.getBoundingClientRect();
      const frac = clamp((clientY - r.top) / r.height, 0, 1);
      setNotch(Math.round(frac * 9) - 5);
    };
    handleTrack.addEventListener('pointerdown', e => {
      active = true; handleTrack.setPointerCapture(e.pointerId); applyFromY(e.clientY);
    });
    handleTrack.addEventListener('pointermove', e => { if (active) applyFromY(e.clientY); });
    handleTrack.addEventListener('pointerup', () => { active = false; });
    handleTrack.addEventListener('pointercancel', () => { active = false; });
  }

  function toggleDoors() {
    ensureAudio();
    if (GAME.speed > 0.25) { showBanner('停車確認', '停車してからドアを開けてください', '#ef4444'); return; }
    if (ownBusy()) { showBanner('乗降中', 'お客様の乗り降りが終わるまでお待ちください', '#f59e0b'); return; }
    GAME.doorsOpen = !GAME.doorsOpen;
    document.getElementById('btn-doors').classList.toggle('active', GAME.doorsOpen);
    if (SND.buf && soundEnabled) sndDoor(GAME.doorsOpen); else playChime(GAME.doorsOpen);
    if (GAME.doorsOpen && GAME.phase === 'STOPPED') {
      GAME.phase = 'BOARDED'; GAME.boardTimer = 1.6;
      document.getElementById('mission-status').textContent = 'お客様乗降中...';
    } else if (!GAME.doorsOpen && GAME.phase === 'BOARDED') {
      const next = GAME.targetIdx + GAME.dir;
      if (next < 0 || next >= STATIONS.length) {
        GAME.dir *= -1; onReverse();
        GAME.targetIdx = clamp(GAME.targetIdx + GAME.dir, 0, STATIONS.length - 1);
        showBanner('終点折返し!', '反対方面へ出発進行', '#38bdf8');
      } else {
        GAME.targetIdx = next;
      }
      GAME.phase = 'DRIVING';
      document.getElementById('mission-status').textContent = 'レバーを下に下げて発車！';
    }
  }

  document.getElementById('btn-doors').addEventListener('click', toggleDoors);
  document.getElementById('btn-horn').addEventListener('click', playTramBell);
  document.getElementById('btn-eb-quick').addEventListener('click', () => setBrake(5));
  document.getElementById('btn-sound').addEventListener('click', e => {
    soundEnabled = !soundEnabled;
    e.currentTarget.textContent = soundEnabled ? '音ON' : '音OFF';
    e.currentTarget.classList.toggle('active', soundEnabled);
    if (!soundEnabled && motorGain) motorGain.gain.value = 0;
    if (!soundEnabled) sndHush();
  });
  document.getElementById('btn-env').addEventListener('click', e => {
    const order = ['rain', 'day', 'sunset', 'night'];
    const labels = { rain: '雨上がり', day: '昼', sunset: '夕暮れ', night: 'ナイト' };
    GAME.env = order[(order.indexOf(GAME.env) + 1) % order.length];
    setEnv(GAME.env); e.currentTarget.textContent = labels[GAME.env];
  });
  document.getElementById('btn-lights').addEventListener('click', e => {
    GAME.lightsOn = !GAME.lightsOn; e.currentTarget.classList.toggle('active', GAME.lightsOn);
    applyLights();
  });
  document.getElementById('btn-dir').addEventListener('click', () => {
    if (GAME.speed > 0.3) return;
    GAME.dir *= -1; onReverse();
    GAME.targetIdx = clamp(GAME.targetIdx + GAME.dir, 0, STATIONS.length - 1);
    showBanner('折返し', GAME.dir > 0 ? '芳賀・高根沢工業団地行' : '宇都宮駅東口行', '#38bdf8');
  });

  function onReverse() {
    GAME.sOpp = GAME.sHero + GAME.dir * 700; GAME.over = false; GAME.gapT = 0;
    heroTrain.placeAt(GAME.sHero, GAME.dir); snapCam(GAME.camMode); resetFollow();
  }
  // Camera Presets
  const CAM_PRESETS = {
    chase:  { fwd: -28, side: -4.6, up: 8.4, tgtFwd: 9, tgtUp: 2.0 },
    cab:    { fwd: 11.75, side: -0.15, up: 2.28, tgtFwd: 32, tgtUp: 1.7 },
    hero:   { fwd: 25,  side: 9.5, up: 3.4, tgtFwd: 4, tgtUp: 1.9 },
    aerial: { fwd: -30, side: 24, up: 48, tgtFwd: 12, tgtUp: 0 }
  };
  // 運転台視点は先頭車に固定。ドラッグで見回せる（離すと正面へ戻る）
  const cabV = new T.Vector3(), cabLook = { yaw: 0, pitch: 0 };
  function cabCam() {
    const o = CAM_PRESETS.cab, A = heroTrain.carA; A.updateMatrixWorld();
    const lx = o.fwd - CARX;
    camera.position.copy(cabV.set(lx, o.up, o.side).applyMatrix4(A.matrixWorld));
    const c = Math.cos(cabLook.yaw), s = Math.sin(cabLook.yaw);
    controls.target.copy(cabV.set(lx + c * 20, o.up - 1.1 + cabLook.pitch * 20, o.side + s * 20).applyMatrix4(A.matrixWorld));
    camera.lookAt(controls.target);
  }
  Object.defineProperty(RUN, 'dir', { get: () => GAME.dir });
  // 注視点からカメラまでの間に建物などがあるか（樹木・ガラス・影の板は数えない）
  const ray = new T.Raycaster(), rayA = new T.Vector3(), rayB = new T.Vector3();
  function blocked(a, b) {
    rayA.set(...a); rayB.set(...b).sub(rayA); ray.far = rayB.length() + 1.5; ray.set(rayA, rayB.normalize());
    for (const [i, g] of chunks) { if (Math.abs((i + 0.5) * CH - GAME.sHero) > CH * 1.5) continue; for (const o of g.children) { if (o.isMesh && !o.isInstancedMesh && !o.material.transparent && !o.material.alphaTest && ray.intersectObject(o, false).length) return true; } }
    return false;
  }
  function snapCam(mode) {
    GAME.camMode = mode;
    const p = heroTrain.placeAt(GAME.sHero, GAME.dir);
    const o = CAM_PRESETS[mode] || CAM_PRESETS.chase;
    const fx = Math.cos(p.heading) * GAME.dir, fz = -Math.sin(p.heading) * GAME.dir;
    if (mode === 'cab') { cabCam(); return; }
    const wide = camera.aspect < 0.8 ? 1.4 : 1; // 縦画面では引いて編成全体を収める
    const sd = o.side * GAME.dir;
    if (mode === 'hero') { // 線路に沿った位置から、建物に入らず見通しのきく候補を選ぶ
      const D = GAME.dir, base = D > 0 ? LANE_LRT_MAIN : LANE_LRT_OPP, g = sampleRoute(GAME.sHero + D * o.tgtFwd, base); let best = null;
      for (const [f, l] of [[o.fwd, o.side], [22, 6.5], [22, -6.5], [19, 4.6], [24, -9.5], [16, 3.8]]) {
        const q = sampleRoute(GAME.sHero + D * f * wide, base + D * l), P = [q.x, Math.max(q.y, p.y) + o.up * wide, q.z]; best = best || P;
        if (!blocked([g.x, p.y + 3.6, g.z], P)) { best = P; break; }
      }
      controls._d.theta = controls._d.phi = 0; controls.target.set(g.x, p.y + o.tgtUp, g.z); camera.position.set(...best); controls.update(); return;
    }
    controls._d.theta = controls._d.phi = 0; controls.target.set(p.x + fx * o.tgtFwd, p.y + o.tgtUp, p.z + fz * o.tgtFwd);
    camera.position.set(p.x + fx * o.fwd * wide + p.nx * sd, p.y + o.up * wide, p.z + fz * o.fwd * wide + p.nz * sd);
    controls.update();
  }
  document.getElementById('cam-group').querySelectorAll('button[data-cam]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('cam-group').querySelectorAll('button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active'); snapCam(btn.dataset.cam);
    });
  });

  // German Tram Livery Swatches
  const cGrp = document.getElementById('color-group');
  [
    { name: 'ライトライン イエロー', hex: '#f8b800' },
    { name: 'ブルー', hex: '#0055a4' },
    { name: 'ティール', hex: '#008c95' },
    { name: 'レッド', hex: '#c8102e' },
    { name: 'ホワイト', hex: '#eef2f6' }
  ].forEach((lv, i) => {
    const b = document.createElement('button'); b.type = 'button';
    b.className = 'swatch' + (i === 0 ? ' active' : '');
    b.style.background = lv.hex; b.title = lv.name;
    b.addEventListener('click', () => {
      germanPaintMat.color.set(lv.hex).convertSRGBToLinear();
      cGrp.querySelectorAll('.swatch').forEach(x => x.classList.remove('active')); b.classList.add('active');
    });
    cGrp.appendChild(b);
  });

  // Keyboard bindings (W/S = Mascon Power, ArrowUp/ArrowDown or J/K = Brake Lever, Space = EB)
  window.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') setNotch(getNotch() - 1);      // Up = Brake
    else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') setNotch(getNotch() + 1); // Down = Accel
    else if (e.key === ' ') { e.preventDefault(); setNotch(-5); }                                // Space = EB
    else if (e.key === 'd' || e.key === 'D') toggleDoors();
    else if (e.key === 'h' || e.key === 'H') playTramBell();
  });

  function resize() {
    const w = viewport.clientWidth || window.innerWidth, h = viewport.clientHeight || window.innerHeight;
    applyTier(Q.tier); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  Q.tier = Q.mode === 'auto' ? autoTier() : Q.mode; resize(); setEnv('rain'); updateLeversUI();
  if (FLEET) FLEET.seal();
  for (let i = 0, n = -1; chunks.size !== n; i++) { n = chunks.size; await BOOT.step(0.72 + 0.045 * Math.min(i, 5), '宇都宮の街をつくっています'); updateChunks(GAME.sHero, 1); }
  heroTrain.placeAt(GAME.sHero, GAME.dir); oppTrain.placeAt(GAME.sOpp, -1);
  snapCam('chase');

  // =========================================================================
  // 8c. 実際に乗って録音した音（走行音・ドア・放送・メロディー）
  // =========================================================================
  const SND_DATA = window.LRT_SOUND;
  const SND = { buf: null, loading: false, out: null, run: null, idle: null, roll: null, voice: [], busy: 0, next: 0, said: '', beepAt: 0, played: [] };
  function sndLoad() {
    if (!SND_DATA || SND.loading || !audioCtx) return; SND.loading = true;
    const s = atob(SND_DATA.b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    audioCtx.decodeAudioData(a.buffer, b => {
      const X = audioCtx; SND.buf = b; SND.out = X.createGain(); const c = X.createDynamicsCompressor(); c.threshold.value = -14; c.ratio.value = 4; SND.out.gain.value = 1.5; SND.out.connect(c); c.connect(X.destination);
      SND.run = X.createGain(); SND.run.gain.value = 0; SND.run.connect(SND.out);
      for (const k of ['idle', 'roll']) { const q = X.createBufferSource(), g = X.createGain(), [p, l] = SND_DATA.pos[k]; q.buffer = b; q.loop = true; q.loopStart = p + 0.1; q.loopEnd = p + l - 0.3; g.gain.value = 0; q.connect(g); g.connect(SND.run); q.start(0, p + 0.1); SND[k] = { q, g }; }
      if (motorGain) motorGain.gain.value = 0;
    }, () => {}); // 読み込めないときは従来の合成音のまま
  }
  function sndPlay(k, after = 0, gain = 1, voice = false) {
    const [p, l] = SND_DATA.pos[k], q = audioCtx.createBufferSource(), g = audioCtx.createGain(), at = audioCtx.currentTime + after; q.buffer = SND.buf; g.gain.value = gain; q.connect(g); g.connect(SND.out); q.start(at, p, l + 0.05);
    if (voice) { SND.voice.push(q); SND.busy = Math.max(SND.busy, at + l); } SND.played.push(k); if (SND.played.length > 40) SND.played.shift(); return l;
  }
  function sndHush() { SND.voice.forEach(q => { try { q.stop(); } catch {} }); SND.voice = []; SND.busy = 0; }
  // ドア：開＝チャイムと到着放送、閉＝チャイム→閉まる音→「発車します」
  function sndDoor(open) {
    sndHush(); const i = GAME.targetIdx, up = GAME.dir < 0, now = audioCtx.currentTime;
    if (open) {
      // 到着：チャイム→「○○です」。宇都宮駅東口と行き先は実際の車内放送
      let d; if (i === 0 && up) d = sndPlay('arr0', 0, 1, true);
      else { d = sndPlay('chime', 0, 1, true); if (GAME.phase === 'STOPPED') { d += 0.15; d += sndPlay('n' + i, d, 1, true); if (up) { d += 0.8; d += sndPlay('dest', d, 1, true); } } }
      SND.beepAt = now + Math.max(4.45, d + 0.6);
    } else { sndPlay('chime', 0, 1, true); sndPlay('thud', 1.25, 0.8, true); sndPlay('dep', 2.0, 1, true); SND.said = ''; }
  }
  const grainEnv = Float32Array.from({ length: 33 }, (_, i) => Math.sin(Math.PI * i / 32) ** 2);
  function sndGrain(k, t, gain) { const [p, l] = SND_DATA.pos[k], q = audioCtx.createBufferSource(), g = audioCtx.createGain(); q.buffer = SND.buf; g.gain.value = 0; g.gain.setValueCurveAtTime(grainEnv.map(v => v * gain), SND.next, 0.24); q.connect(g); g.connect(SND.run); q.start(SND.next, p + clamp(t + (Math.random() - 0.5) * 0.05, 0.02, l - 0.27), 0.25); }
  function sndStep() {
    if (!audioCtx) return; if (!SND.buf) { sndLoad(); return; }
    const X = audioCtx, now = X.currentTime, v = GAME.speed, on = soundEnabled, set = (g, x, T = 0.12) => g.gain.setTargetAtTime(x, now, T);
    set(SND.out, on ? 1.5 : 0, 0.05); set(SND.run, WALK.on ? 0 : now < SND.busy ? 0.6 : 1, 0.25); const r = clamp(v / 11.1, 0, 1); set(SND.idle.g, 0.9 - 0.3 * r); set(SND.roll.g, 0.8 * Math.pow(r, 1.35)); SND.roll.q.playbackRate.setTargetAtTime(0.72 + 0.28 * r, now, 0.15);
    // 加速・減速の音は、録音のうち今の速度に当たる所を細かくつないで鳴らす
    if (SND.next < now) SND.next = now + 0.02;
    while (SND.next < now + 0.16) {
      if (on && !WALK.on && !GAME.doorsOpen) {
        if (GAME.pwr > 0 && !GAME.over && (v > 0.05 || !GAME.doorsOpen)) sndGrain('acc', v < 6 ? 0.1 + v : 5.2 + Math.random() * 1.5, (v > 10.6 ? 0.45 : 0.7 + 0.1 * GAME.pwr));
        else if ((GAME.brk > 0 || GAME.over) && v > 0.25) sndGrain('dec', v > 6.4 ? clamp((11.1 - v) * 0.7, 0.2, 3.2) : 11.45 - v, 1);
      }
      SND.next += 0.12;
    }
    if (GAME.doorsOpen && on && !WALK.on && now > SND.beepAt) { sndPlay('beep', 0, 0.8); SND.beepAt = now + 4.05; }
    // 発車して速度が乗ったら次の停留場の放送
    const key = GAME.targetIdx + '|' + GAME.dir, d = (STATIONS[GAME.targetIdx].s - GAME.sHero) * GAME.dir;
    if (on && !WALK.on && GAME.phase === 'DRIVING' && SND.said !== key && v > 3.5 && now > SND.busy + 0.4 && d > 60) { SND.said = key; const i = GAME.targetIdx; sndPlay(i === 18 ? 'mel' : 'ding', 0, 1, true); let t = i === 18 ? 8.9 : 2; t += sndPlay('s' + i, t, 1, true); if (i === 0) { t += 0.8; t += sndPlay('mel', t, 1, true); sndPlay('term', t + 0.3, 1, true); } }
    if (WALK.on && SND.voice.length) sndHush();
  }
  for (const e of ['pointerup', 'touchend', 'keydown']) window.addEventListener(e, () => { if (soundEnabled) { ensureAudio(); sndLoad(); } }, { passive: true });

  // =========================================================================
  // 8d. 対向列車：停留場に止まり、ドアを開けて人が乗り降りしてから発車する
  // =========================================================================
  const OPP = { done: -1, at: -1, t: 0, open: false, prog: 0, prev: null, od: 0, crew: [], doors: null };
  const makeCrew = (n, seed) => Array.from({ length: n }, (_, i) => { const w = walker(i + seed); w.mesh.visible = false; scene.add(w.mesh); return Object.assign(w, { on: i < 4, path: null, u: 0, leg: 0, wait: 0 }); });
  const crewStand = p => { for (const k of ['legL', 'legR', 'armL', 'armR', 'kneeL', 'kneeR']) p[k].rotation.z = 0; };
  OPP.crew = makeCrew(6, 40);
  const oppStopS = i => STATIONS[i].sd[-GAME.dir > 0 ? 0 : 1];
  const OPP_NEAR = 170;
  function oppReset() { OPP.done = OPP.at = -1; OPP.t = 0; OPP.open = false; OPP.prog = 0; OPP.set = -1; OPP.crew.forEach(p => { p.mesh.visible = false; p.path = null; }); }
  // ホーム上の点。along=進行方向の位置, out=ドアの線からホーム奥への距離
  function doorPt(sc, od, along, out) { const p = sampleRoute(sc + od * along, -od * (3.2 + out)); return new T.Vector3(p.x, p.y + 0.33, p.z); }
  const DOOR_AT = [8.4, 2.4, -2.4, -8.4]; // 編成の中心から見たドアの位置（前から）
  // 乗る人：ドアの脇で待って中へ。降りる人：先に出て、ホームを歩いて立ち止まる
  function crewSet(crew, sc, od, seed) {
    const r = rng(seed);
    crew.forEach((p, n) => {
      const a = DOOR_AT[n < 4 ? n : n - 3], q = 0.9 * (n % 2 ? 1 : -1); p.a = a; p.n = n;
      p.path = p.on ? [doorPt(sc, od, a + q, 0.75 + r() * 0.4), doorPt(sc, od, a, 0.55), doorPt(sc, od, a, -0.75)] : [doorPt(sc, od, a, -0.75), doorPt(sc, od, a, 0.6), doorPt(sc, od, a + (n % 2 ? 4.5 : -4.5), 0.75)];
      p.u = 0; p.leg = 0; p.wait = p.on ? 3.2 + r() * 1.4 : 0.9 + r() * 0.5; p.mesh.visible = p.on; p.mesh.position.copy(p.path[0]); walkPose(p, 0); crewStand(p);
      const d = doorPt(sc, od, a, -0.75); p.mesh.rotation.y = Math.atan2(-(d.z - p.path[0].z), d.x - p.path[0].x);
    });
  }
  function crewStep(crew, t, dt) {
    crew.forEach(p => {
      if (!p.path || t < p.wait || p.leg > 1) return;
      const A = p.path[p.leg], B = p.path[p.leg + 1], L = Math.max(0.01, A.distanceTo(B)); p.mesh.visible = true; p.u += 1.15 * dt; const u = Math.min(1, p.u / L);
      p.mesh.position.lerpVectors(A, B, u); p.mesh.rotation.y = Math.atan2(-(B.z - A.z), B.x - A.x); walkPose(p, t * 5.2);
      if (u >= 1) { p.leg++; p.u = 0; if (p.leg > 1) { if (p.on) p.mesh.visible = false; else crewStand(p); } }
    });
  }
  // 速度を決めたあと、位置を進める前に呼ぶ
  function oppStation(dt) {
    const od = -GAME.dir; if (OPP.od !== od || (OPP.prev !== null && Math.abs(GAME.sOpp - OPP.prev) > 20)) { OPP.od = od; oppReset(); }
    if (OPP.at < 0) {
      for (let i = 0; i < STATIONS.length; i++) {
        const d = (oppStopS(i) - GAME.sOpp) * od; if (i === OPP.done || d < -1 || d > OPP_NEAR) continue;
        if (OPP.set !== i) { OPP.set = i; crewSet(OPP.crew, oppStopS(i), od, i * 7 + 3); }
        GAME.vOpp = Math.min(GAME.vOpp, Math.max(0.25, Math.sqrt(2 * 0.9 * Math.max(0, d - 0.05))));
        if (d <= Math.max(0.08, GAME.vOpp * dt)) { GAME.sOpp = oppStopS(i); GAME.vOpp = 0; OPP.at = i; OPP.t = 0; }
      }
    }
    if (OPP.at >= 0) {
      GAME.vOpp = 0; const was = OPP.t, last = OPP.at === (od > 0 ? STATIONS.length - 1 : 0); OPP.t += dt;
      const flip = (o, k) => { OPP.open = o; const far = Math.abs(GAME.sOpp - (WALK.on ? WALK.s : GAME.sHero)); if (SND.buf && soundEnabled && !WALK.on && far < 45 && audioCtx.currentTime > SND.busy) sndPlay(k, 0, 0.35 * (1 - far / 45)); };
      if (was < 1 && OPP.t >= 1) flip(true, 'chime');
      if (!last && was < 9 && OPP.t >= 9) flip(false, 'chime');
      // 発車：すぐ前の信号が青になるまで停留場で待つ
      if (!last && OPP.t >= 11 && !signals.some(g => (g.isRed || g.isYellow) && !(g.only && g.only !== od) && (d => d > -1 && d < 40)((g.s - od * g.half - GAME.sOpp) * od - TRAM_HALF))) { OPP.done = OPP.at; OPP.at = -1; }
    }
    OPP.prog += ((OPP.open ? 1 : 0) - OPP.prog) * Math.min(1, dt * 5.5);
    const a = clamp(OPP.prog / 0.28, 0, 1), b = clamp((OPP.prog - 0.22) / 0.78, 0, 1);
    if (!OPP.doors) OPP.doors = oppTrain.doors.filter(d => d.k === (d.mesh.parent.parent === oppTrain.carB ? 1 : -1));
    OPP.doors.forEach(d => { d.mesh.position.z = d.cz + (d.oz - d.cz) * a; d.mesh.position.x = d.cx + (d.ox - d.cx) * b; });
    if (OPP.at >= 0) crewStep(OPP.crew, OPP.t - 1, dt);
  }

  // 自分の電車：次の停留場で人が待ち、ドアを開けると実際に止まった位置のドアから乗り降りする
  const OWN = { crew: makeCrew(7, 60), key: '', i: -1, go: false, t: 0 };
  function ownCrew(dt) {
    const dir = GAME.dir, key = i => i + '|' + dir;
    const i = STATIONS.findIndex((st, k) => { const d = (st.s - GAME.sHero) * dir; return d > -6 && d < OPP_NEAR && key(k) !== OWN.key; });
    // 発車したあと次の停留場に近づいたら、そこで待つ人を用意する
    if (i >= 0 && !GAME.doorsOpen) { OWN.key = key(i); OWN.i = i; OWN.go = false; OWN.t = 0; crewSet(OWN.crew, STATIONS[i].s, dir, i * 11 + (dir > 0 ? 5 : 6)); }
    if (OWN.i < 0) return;
    if (GAME.doorsOpen && !OWN.go && GAME.speed < 0.3 && Math.abs(STATIONS[OWN.i].s - GAME.sHero) < 6 && OWN.key === key(OWN.i)) {
      OWN.go = true; OWN.t = 0; const sc = GAME.sHero;
      OWN.crew.forEach((p, n) => { p.wait = p.on ? 2.3 + (n % 3) * 0.35 : 0.5 + (n % 3) * 0.3; if (p.on) { p.path[1] = doorPt(sc, dir, p.a, 0.55); p.path[2] = doorPt(sc, dir, p.a, -0.75); } else p.path = [doorPt(sc, dir, p.a, -0.75), doorPt(sc, dir, p.a, 0.6), doorPt(sc, dir, p.a + (n % 2 ? 4.5 : -4.5), 0.75)]; });
    }
    if (OWN.go) { OWN.t += dt; crewStep(OWN.crew, OWN.t, dt); }
  }
  // まだドアを通っている（これから通る）人がいるか
  const ownBusy = () => GAME.doorsOpen && OWN.go && OWN.t < 12 && OWN.crew.some(p => p.leg < (p.on ? 2 : 1));

  // =========================================================================
  // 8b. 散策モード：電車を止めたまま、沿線を高速でスライドして見て回る
  // =========================================================================
  const WALK = { on: false, s: 30, goal: null, run: 0, v: 0, speed: 100, view: 'left', yaw: 0, pitch: -0.02, lat: -14.4, h: 1.7, held: 0, keep: null, move: 0 };
  const WALK_VIEWS = {
    left:  { name: '左歩道', lat: -14.4, h: 1.7, pitch: 0.02 },
    right: { name: '右歩道', lat: 14.4, h: 1.7, pitch: 0.02 },
    track: { name: '線路', lat: -1.75, h: 2.4, pitch: -0.03 },
    low:   { name: '上空', lat: 0, h: 30, pitch: -0.36 },
    high:  { name: '高空', lat: 0, h: 120, pitch: -0.85 }
  };
  const WALK_SPOTS = [[98, '駅東口の急カーブ'], [1010, '駅東公園'], [OVER.c, '峰立体（国道4号）'], [2842, 'ベルモール'], [3310, '平出高架橋（鬼怒通りと立体交差）'], [3790, '平石車両基地'], [3896, '新4号国道をくぐる'], [4310, '平石中央小学校'], [5210, '鬼怒川橋梁'], [6240, '飛山の谷'], [6633, '飛山城通りの高架'], [7700, '清原工業団地'], [9100, 'グリーンスタジアム'], [10200, '野高谷高架橋'], [11174, 'ゆいの杜の街'], [12720, '芳賀工業団地'], [13434, '芳賀の谷'], [13860, 'かしの森公園'], [14900, '終点の先の道']];
  const W$ = id => document.getElementById(id);
  const lastS = ROUTE_LEN - 5;
  {
    W$('walk-ticks').innerHTML = STATIONS.map(st => `<i style="left:${st.s / ROUTE_LEN * 100}%"></i>`).join('');
    W$('walk-jump').innerHTML = '<option value="">駅・見どころへ移動</option><optgroup label="停留場">' + STATIONS.map(st => `<option value="${st.s}">${st.code} ${st.name}</option>`).join('') + '</optgroup><optgroup label="見どころ">' + WALK_SPOTS.map(([s, n]) => `<option value="${s}">${n}</option>`).join('') + '</optgroup>';
    W$('walk-views').innerHTML = Object.entries(WALK_VIEWS).map(([k, v]) => `<button type="button" data-v="${k}" aria-pressed="false">${v.name}</button>`).join('');
    W$('walk-speeds').innerHTML = [30, 100, 300, 1000].map(v => `<button type="button" data-k="${v}" aria-pressed="false">${v}</button>`).join('');
    W$('walk-range').max = lastS;
  }
  // 左右の歩道に立てない場所（駅前広場・鬼怒川の堤防）では線路寄りに寄せる
  function walkLat(s, lat) {
    if (Math.abs(lat) < 9) return lat;
    const tight = Math.max(1 - smooth(clamp((s - 122) / 40, 0, 1)), hump(s, 4860, 4900, 5530, 5570, 1), hump(s, 3835, 3860, 3930, 3955, 1));
    if (isSide(s)) return lat > 0 ? (s < 8260 ? 15.6 : 8) : s < 8290 ? -8 : -6.7; // 清原は道路のわき
    return Math.sign(lat) * (Math.abs(lat) + (8.4 - Math.abs(lat)) * tight);
  }
  const walkY = (s, lat) => isStreet(s) || s < 119 || Math.abs(lat) < 5 ? surfY(s, lat) : terrainY(s);
  function walkPlace() {
    const s = WALK.s; let i = 0; while (i < STATIONS.length - 1 && STATIONS[i + 1].s <= s) i++;
    const near = STATIONS.find(t => Math.abs(t.s - s) < 25), nx = STATIONS[Math.min(i + 1, STATIONS.length - 1)];
    return near ? near.name : s < STATIONS[0].s ? STATIONS[0].name : STATIONS[i].name + ' 〜 ' + nx.name;
  }
  function walkUI() {
    W$('walk-place').textContent = walkPlace();
    W$('walk-sub').textContent = `${(Math.max(0, WALK.s - 30) / 1000).toFixed(2)}km地点　${roadName(WALK.s)}`;
    if (!WALK.held) W$('walk-range').value = WALK.goal ?? WALK.s;
    W$('walk-back').setAttribute('aria-pressed', WALK.run < 0); W$('walk-fwd').setAttribute('aria-pressed', WALK.run > 0);
    W$('walk-back').textContent = WALK.run < 0 ? '■ 停止' : '◀ 戻る'; W$('walk-fwd').textContent = WALK.run > 0 ? '■ 停止' : '進む ▶';
  }
  function walkMarks() {
    W$('walk-views').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === WALK.view));
    W$('walk-speeds').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.k === WALK.speed));
  }
  function walkGo(s) { WALK.run = 0; WALK.v = 0; WALK.goal = clamp(s, 5, lastS); }
  function walkView(k) { WALK.view = k; WALK.pitch = WALK_VIEWS[k].pitch; walkMarks(); }
  function walkEnter() {
    if (WALK.on) return;
    WALK.keep = { speed: GAME.speed, pwr: GAME.pwr, brk: GAME.brk };
    GAME.speed = 0; GAME.pwr = 0;
    Object.assign(WALK, { on: true, s: GAME.sHero, goal: null, run: 0, v: 0, yaw: GAME.dir > 0 ? 0 : Math.PI, move: 0 });
    controls._d.theta = controls._d.phi = 0; controls._scale = 1;
    const v = WALK_VIEWS[WALK.view]; WALK.lat = v.lat; WALK.h = v.h; WALK.pitch = v.pitch;
    document.body.classList.add('walk'); fbEl.classList.remove('show'); walkMarks(); walkUI();
  }
  function walkLeave(drive) {
    if (!WALK.on) return;
    WALK.on = false; WALK.move = 0; walkKeys.clear(); document.body.classList.remove('walk');
    controls._d.theta = controls._d.phi = 0; controls._scale = 1;
    if (drive) { // 今いる場所に電車を置いて運転を始める
      GAME.sHero = clamp(WALK.s, 16, TRACK_END - 16); GAME.pwr = 0; GAME.brk = 2; GAME.speed = 0; GAME.doorsOpen = false; GAME.atsLocked = false;
      W$('btn-doors').classList.remove('active');
      let t = GAME.dir > 0 ? STATIONS.findIndex(q => q.s > GAME.sHero + 20) : STATIONS.length - 1 - [...STATIONS].reverse().findIndex(q => q.s < GAME.sHero - 20);
      if (t < 0 || t >= STATIONS.length) { GAME.dir *= -1; t = GAME.dir > 0 ? 1 : STATIONS.length - 2; }
      GAME.targetIdx = t; GAME.phase = 'DRIVING'; resetApproach(); updateLeversUI();
      W$('mission-status').textContent = 'レバーを下に下げて発車！';
    } else Object.assign(GAME, WALK.keep);
    GAME.over = false; GAME.sOpp = GAME.sHero + GAME.dir * 700;
    updateChunks(GAME.sHero, 99); snapCam(GAME.camMode); resetFollow();
  }
  // 毎フレーム：位置を進めてカメラを置く
  function walkStep(dt) {
    const key = (walkKeys.has('f') ? 1 : 0) - (walkKeys.has('b') ? 1 : 0), face = Math.cos(WALK.yaw) >= 0 ? 1 : -1;
    const want = (key ? key * face : WALK.run) * WALK.speed / 3.6;
    if (key || controls._scale !== 1) WALK.goal = null;
    if (WALK.goal !== null) { // スライダー・ジャンプ：滑るように追いつく
      const d = WALK.goal - WALK.s; WALK.s += Math.sign(d) * Math.min(Math.abs(d), Math.max(4, Math.min(3200, Math.abs(d) * 5)) * dt);
      if (Math.abs(WALK.goal - WALK.s) < 0.05) WALK.goal = null;
    } else {
      WALK.v += (want - WALK.v) * Math.min(1, dt * 5); if (Math.abs(WALK.v) < 0.02 && !want) WALK.v = 0;
      // ホイール・ピンチでも前後に動く
      WALK.s += WALK.v * dt - Math.log(controls._scale) * 90 * face;
    }
    controls._scale = 1;
    if (WALK.s <= 5 || WALK.s >= lastS) { WALK.s = clamp(WALK.s, 5, lastS); WALK.run = 0; WALK.v = 0; }
    // 見回し
    WALK.yaw += controls._d.theta * 0.3; WALK.pitch = clamp(WALK.pitch - controls._d.phi * 0.22, -1.5, 1.1);
    controls._d.theta *= Math.pow(0.001, dt); controls._d.phi *= Math.pow(0.001, dt);
    controls._d.theta *= 0.7; controls._d.phi *= 0.7;
    const V = WALK_VIEWS[WALK.view], q = Math.min(1, dt * 5); WALK.lat += (V.lat - WALK.lat) * q; WALK.h += (V.h - WALK.h) * q;
    const lat = walkLat(WALK.s, WALK.lat), p = sampleRoute(WALK.s, lat), a = p.heading + WALK.yaw, cp = Math.cos(WALK.pitch);
    camera.position.set(p.x, walkY(WALK.s, lat) + WALK.h, p.z);
    controls.target.set(p.x + Math.cos(a) * cp * 10, camera.position.y + Math.sin(WALK.pitch) * 10, p.z - Math.sin(a) * cp * 10);
    camera.lookAt(controls.target);
    walkUI();
  }
  const walkKeys = new Set();
  W$('btn-walk').addEventListener('click', walkEnter);
  W$('walk-more').addEventListener('click', () => { const p = W$('walk-panel').classList.toggle('open'); W$('walk-more').setAttribute('aria-expanded', p); W$('walk-more').textContent = p ? 'たたむ' : 'メニュー'; });
  W$('walk-exit').addEventListener('click', () => walkLeave(false));
  W$('walk-drive').addEventListener('click', () => walkLeave(true));
  const runBtn = d => () => { WALK.goal = null; WALK.run = WALK.run === d ? 0 : d; };
  W$('walk-fwd').addEventListener('click', runBtn(1)); W$('walk-back').addEventListener('click', runBtn(-1));
  W$('walk-prev').addEventListener('click', () => { const at = WALK.goal ?? WALK.s; walkGo([...STATIONS].reverse().find(t => t.s < at - 8)?.s ?? STATIONS[0].s); });
  W$('walk-next').addEventListener('click', () => { const at = WALK.goal ?? WALK.s; walkGo(STATIONS.find(t => t.s > at + 8)?.s ?? STATIONS[STATIONS.length - 1].s); });
  W$('walk-jump').addEventListener('change', e => { if (e.target.value) walkGo(+e.target.value); e.target.value = ''; e.target.blur(); });
  W$('walk-turn').addEventListener('click', () => { WALK.yaw += Math.PI; });
  W$('walk-views').addEventListener('click', e => { const b = e.target.closest('button'); if (b) walkView(b.dataset.v); });
  W$('walk-speeds').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { WALK.speed = +b.dataset.k; walkMarks(); } });
  {
    const R = W$('walk-range');
    R.addEventListener('pointerdown', () => { WALK.held = 1; }); for (const n of ['pointerup', 'pointercancel', 'blur']) R.addEventListener(n, () => { WALK.held = 0; });
    R.addEventListener('input', () => walkGo(+R.value));
  }
  W$('walk-copy').addEventListener('click', async () => {
    const y = ((WALK.yaw % 6.2832) + 6.2832) % 6.2832, dirs = ['芳賀方面', '芳賀に向かって左', '宇都宮駅方面', '芳賀に向かって右'][Math.round(y / (Math.PI / 2)) % 4];
    const txt = `【散策地点】${walkPlace()}（${(Math.max(0, WALK.s - 30) / 1000).toFixed(2)}km・${roadName(WALK.s)}）視点:${WALK_VIEWS[WALK.view].name} 向き:${dirs}`, B = W$('walk-copy');
    try { await navigator.clipboard.writeText(txt); B.textContent = 'コピーしました'; } catch { W$('walk-text').value = txt; W$('walk-text').hidden = false; W$('walk-text').select(); B.textContent = '下の文を選んでコピー'; }
    setTimeout(() => { B.textContent = '場所をコピー'; }, 2500);
  });
  // 運転用のキー操作より先に受け取る
  const WK = { ArrowUp: 'f', w: 'f', W: 'f', ArrowDown: 'b', s: 'b', S: 'b' };
  window.addEventListener('keydown', e => {
    if (!WALK.on) return;
    if (e.key !== 'Escape' && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.stopImmediatePropagation(); return; }
    if (WK[e.key]) { walkKeys.add(WK[e.key]); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'a') { controls._d.theta += 0.12; e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'd') { controls._d.theta -= 0.12; e.preventDefault(); }
    else if (e.key === 'Escape') walkLeave(false);
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('keyup', e => { if (WK[e.key]) walkKeys.delete(WK[e.key]); });
  window.addEventListener('blur', () => { walkKeys.clear(); WALK.held = 0; });

  // =========================================================================
  // 9. MAIN SIMULATION LOOP
  // =========================================================================
  await BOOT.step(0.97, '出発準備中');
  // =========================================================================
  // 8e. 運転台の計器・レバー、水面、遠景を毎フレーム動かす
  // =========================================================================
  let meterAt = -9, levA = 0;
  function drawMeter() {
    const [c, x] = meterCv, n = getNotch(), kmh = GAME.speed * 3.6, st = STATIONS[GAME.targetIdx], d = Math.round((st.s - GAME.sHero) * GAME.dir);
    x.fillStyle = '#04080d'; x.fillRect(0, 0, 1536, 192); x.textBaseline = 'middle'; x.textAlign = 'left'; const F = (w, z) => { x.font = `${w} ${z}px ${JP}`; };
    // 左：扉・架線電圧・ブレーキ
    F(700, 24); const row = (i, k, v, hue) => { x.fillStyle = '#7f95a8'; x.fillText(k, 22, 34 + i * 42); x.fillStyle = hue; x.fillText(v, 190, 34 + i * 42); };
    row(0, 'ドア', GAME.doorsOpen ? '開' : '全閉', GAME.doorsOpen ? '#ff6a4a' : '#5fe08c'); row(1, '電圧', `${745 + Math.round(Math.sin(performance.now() / 900) * 6) - GAME.pwr * 9} V`, '#e8f2fa'); row(2, 'ブレーキ', GAME.brk ? (GAME.brk === 5 ? '非常' : 'B' + GAME.brk) : '緩解', GAME.brk ? '#ffc93c' : '#5fe08c'); row(3, 'ライト', GAME.lightsOn ? '点灯' : '消灯', '#e8f2fa');
    for (let i = 0; i < 9; i++) { const v = i - 4, on = v < 0 ? n <= v : v > 0 ? n >= v : n === 0; x.fillStyle = on ? (v < 0 ? '#ffc93c' : v > 0 ? '#45d67e' : '#fff') : '#1b2a38'; x.fillRect(400, 166 - i * 19, 84, 13); }
    // 中：速度計
    const cx = 700, cy = 150, r = 118, ang = v => Math.PI * (1 + v / 50); x.lineWidth = 12; x.strokeStyle = '#18293a'; x.beginPath(); x.arc(cx, cy, r, Math.PI, 2 * Math.PI); x.stroke(); x.strokeStyle = '#ff5a48'; x.beginPath(); x.arc(cx, cy, r, ang(40), 2 * Math.PI); x.stroke(); x.strokeStyle = '#46c8ff'; x.beginPath(); x.arc(cx, cy, r, Math.PI, ang(Math.min(50, kmh) + 0.01)); x.stroke();
    x.textAlign = 'center'; F(700, 20); x.fillStyle = '#c9d8e4'; for (let v = 0; v <= 50; v += 10) x.fillText(v, cx + Math.cos(ang(v)) * 88, cy + Math.sin(ang(v)) * 88 + (v % 50 ? 0 : -8));
    x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(ang(kmh)) * 104, cy + Math.sin(ang(kmh)) * 104); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.arc(cx, cy, 11, 0, 7); x.fill();
    F(800, 88); x.fillText(Math.round(kmh), 912, 88); F(700, 22); x.fillStyle = '#7f95a8'; x.fillText('km/h', 912, 146);
    // 右：次の停留場・信号
    x.textAlign = 'left'; F(700, 22); x.fillStyle = '#7f95a8'; x.fillText('次は', 1046, 30); x.fillStyle = '#fff'; F(800, Math.min(38, 460 / st.name.length)); x.fillText(st.name, 1046, 72); F(800, 40); x.fillStyle = '#ffd34d'; x.fillText(`${d} m`, 1046, 128);
    let g = null, gd = 1e9; signals.forEach(q => { if (q.only && q.only !== GAME.dir) return; const e = (q.s - GAME.dir * q.half - GAME.sHero) * GAME.dir - TRAM_HALF; if (e > -6 && e < gd) { gd = e; g = q; } });
    x.fillStyle = !g || gd > 280 ? '#22384a' : g.isRed ? '#ff4336' : g.isYellow ? '#ffc93c' : '#35d98a'; x.beginPath(); x.arc(1470, 128, 26, 0, 7); x.fill(); x.fillStyle = '#7f95a8'; F(700, 22); x.fillText('信号', 1392, 128);
    meterMat.map.needsUpdate = true;
  }
  function animateScenery(t, dt, pF) {
    waterU.value = t; ranges.position.set(pF.x, pF.y, pF.z);
    if (mascon) { const n = getNotch(); levA += (n * (n > 0 ? 0.11 : 0.09) - levA) * Math.min(1, dt * 14); mascon.rotation.z = levA; }
    if (TRAIN3 && t - meterAt > (GAME.camMode === 'cab' && !WALK.on ? 0.1 : 2)) { meterAt = t; drawMeter(); }
  }
  // 動作確認用（URL に ?debug を付けたときだけ）
  if (/[?&]debug\b/.test(location.search)) window.__LRT = { GAME, WALK, heroTrain, oppTrain, renderer, scene, camera, controls, snapCam, setEnv, walkGo, walkView, walkEnter, walkLeave, setNotch, toggleDoors, signals, trafficCars, chunks, Q, STATIONS, MAT, ENV, applyTier, T, get ready() { return BOOT.done; } };
  const clock = new T.Clock(); let frames = 0;
  let last = null, sqGain = null;
  function resetFollow() { last = null; }
  // 急カーブのきしみ音
  function squeal(v) {
    if (!audioCtx) return;
    if (!sqGain) {
      const n = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = audioCtx.createBufferSource(); src.buffer = n; src.loop = true; sqGain = audioCtx.createGain(); sqGain.gain.value = 0;
      for (const [f, q] of [[2350, 38], [3120, 50]]) { const bp = audioCtx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; src.connect(bp); bp.connect(sqGain); }
      sqGain.connect(audioCtx.destination); src.start();
    }
    sqGain.gain.setTargetAtTime(soundEnabled ? v : 0, audioCtx.currentTime, 0.15);
  }

  const stopMark = new T.Group(); scene.add(stopMark);
  { const m = new T.Mesh(new T.PlaneGeometry(0.7, 2.7), new T.MeshBasicMaterial({ color: 0x18e07a, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })); m.rotation.x = -Math.PI / 2; stopMark.add(m); }
  renderer.setAnimationLoop(() => {
    const rawDt = Math.min(clock.getDelta(), 0.25), dt = Math.min(rawDt, 0.05);
    const t = clock.elapsedTime;

    // Real-scale 1:1 physics (m/s & m/s^2)
    const powerAccel = GAME.pwr * 0.65;
    const brakeDecel = GAME.brk === 5 ? 4.8 : GAME.brk * 0.80;
    const netAccel = (GAME.over ? 0 : powerAccel) - Math.max(brakeDecel, GAME.over ? 1.9 : 0) - (GAME.speed > 0 ? 0.08 : 0);
    GAME.speed = clamp(GAME.speed + netAccel * dt, 0, MAX_SPEED);

    GAME.sHero = clamp(GAME.sHero + GAME.dir * GAME.speed * dt, 16, TRACK_END - 16);
    if (WALK.on) walkStep(rawDt);
    const FS = WALK.on ? WALK.s : GAME.sHero;
    // 対向列車：急カーブでは制限速度まで落とす。終端で消えたら前方遠くに再登場
    const oz = LIMIT_ZONES.find(z => GAME.sOpp > z.s0 - 45 && GAME.sOpp < z.s1 + 45);
    GAME.vOpp = (GAME.vOpp ?? 10.5) + clamp((oz ? oz.kmh / 3.6 * 0.9 : 10.5) - (GAME.vOpp ?? 10.5), -1.6 * dt, 0.8 * dt);
    // 対向列車も信号を守る：赤は必ず停止線の手前で止まり、黄は無理なく止まれるときだけ止まる
    const od = -GAME.dir; GAME.oppHold = false;
    for (const g of signals) {
      if (!(g.isRed || g.isYellow) || (g.only && g.only !== od)) continue;
      const d = (g.s - od * g.half - GAME.sOpp) * od - TRAM_HALF - 1.2; if (d < -1 || d > 80) continue;
      const v = GAME.vOpp, lim = d < 0.3 ? 0 : Math.sqrt(2 * 1.2 * d);
      if (v > lim && (g.isRed || v * v <= 2 * 1.35 * Math.max(d, 0.01))) { GAME.vOpp = lim; GAME.oppHold = true; }
    }
    oppStation(dt); ownCrew(dt);
    GAME.sOpp -= GAME.dir * GAME.vOpp * dt; OPP.prev = GAME.sOpp;
    if ((FS - GAME.sOpp) * GAME.dir > 300 || GAME.sOpp < 30 || GAME.sOpp > TRACK_END - 20) {
      const ns = FS + GAME.dir * 850; GAME.oppOn = ns > 200 && ns < TRACK_END - 60;
      GAME.sOpp = GAME.oppOn ? ns : FS + GAME.dir * 400;
    }
    oppTrain.show(GAME.oppOn !== false);

    const pHero = heroTrain.placeAt(GAME.sHero, GAME.dir);
    const pOpp  = oppTrain.placeAt(clamp(GAME.sOpp, 16, TRACK_END - 16), -GAME.dir);
    updateChunks(FS, WALK.on ? 2 : 1);
    const pF = WALK.on ? sampleRoute(FS) : pHero;

    // Keep ground plane & sky dome centered around player train across the 14.5 km real world
    ground.position.x = pF.x;
    ground.position.z = pF.z; ground.position.y = SLOPES.some(([p, q], i) => FS > p - 1100 && FS < q + 1100) ? (FS > 9000 ? HILL[4] : DALE[4]) - 0.5 : -0.34;
    groundTex.offset.set((pF.x / 10) % 1, (-pF.z / 10) % 1);
    skyDome.position.x = pF.x;
    skyDome.position.z = pF.z;

    sndStep();
    if (motorOsc && motorGain && soundEnabled && !SND.buf) {
      motorOsc.frequency.value = 65 + GAME.speed * 18;
      motorGain.gain.value = GAME.speed > 0.2 ? 0.014 + (GAME.speed / MAX_SPEED) * 0.022 : 0;
    }

    // Camera follow
    // 列車の向きの変化に合わせてカメラも回す（90度カーブでも追従）
    if (WALK.on) { /* walkStepでカメラを配置済み */ } else if (GAME.camMode === 'cab') {
      cabLook.yaw = clamp(cabLook.yaw - controls._d.theta * 0.5, -1.9, 1.9); cabLook.pitch = clamp(cabLook.pitch + controls._d.phi * 0.25, -0.35, 0.35);
      controls._d.theta = controls._d.phi = 0; controls._scale = 1;
      if (!controls._drag) { const q = Math.pow(0.12, dt); cabLook.yaw *= q; cabLook.pitch *= q; }
      cabCam();
    } else if (last) {
      const lead = sampleRoute(GAME.sHero + GAME.dir * 5).heading, a = lead - last.h, c = Math.cos(a), s = Math.sin(a);
      for (const v of [camera.position, controls.target]) {
        const ox = v.x - last.x, oz2 = v.z - last.z;
        v.set(pHero.x + ox * c + oz2 * s, v.y + pHero.y - last.y, pHero.z - ox * s + oz2 * c);
      }
    }
    last = { x: pHero.x, y: pHero.y, z: pHero.z, h: sampleRoute(GAME.sHero + GAME.dir * 5).heading };
    // 影のちらつきを抑えるため、光源を影テクセル単位で動かす
    const la = WALK.on ? Math.cos(WALK.yaw) * (WALK.h > 60 ? 40 : 24) : GAME.dir * 14, fx = pF.x + Math.cos(pF.heading) * la, fz = pF.z - Math.sin(pF.heading) * la;
    keyLight.target.position.set(Math.round(fx * 2) / 2, pF.y, Math.round(fz * 2) / 2);
    keyLight.position.copy(keyLight.target.position).addScaledVector(dir, 170);

    // Wheels & Doors
    heroTrain.wheels.forEach(w => { w.rotation.z -= (GAME.speed / 0.3) * dt; });
    oppTrain.wheels.forEach(w => { w.rotation.z -= (GAME.vOpp / 0.3) * dt; });
    GAME.doorProg += ((GAME.doorsOpen ? 1 : 0) - GAME.doorProg) * Math.min(1, dt * 5.5);
    const popT = clamp(GAME.doorProg / 0.28, 0, 1);
    const slideT = clamp((GAME.doorProg - 0.22) / 0.78, 0, 1);
    const doorSide = -1; // ホームは進行方向の左側
    heroTrain.doors.forEach(d => {
      if (d.k !== (d.mesh.parent.parent === heroTrain.carB ? -doorSide : doorSide)) return;
      d.mesh.position.z = d.cz + (d.oz - d.cz) * popT;
      d.mesh.position.x = d.cx + (d.ox - d.cx) * slideT;
    });

    // Release ATS lock once train is completely stopped
    if (GAME.atsLocked && GAME.speed < 0.05) {
      GAME.atsLocked = false;
      showBanner('ATS解除', '青信号と制限30km/hを確認して発車', '#38bdf8');
    }

    // Traffic Signals, Mandatory Red Stop (ATS EB), and 30 km/h Intersection Speed Limit
    const kmh = GAME.speed * 3.6;
    let nearestSig = null, nearestSigDist = Infinity;
    signals.forEach(sg => {
      const CYCLE = 44; // 26s Green, 6s Yellow, 12s Red (fair & realistic!)
      const lt = (t + sg.off) % CYCLE;
      sg.isYellow = lt >= 26 && lt < 32;
      sg.isRed = lt >= 32;
      sg.phaseRem = sg.isRed ? (CYCLE - lt) : (sg.isYellow ? (32 - lt) : (26 - lt));
      const yFlash = sg.isYellow && sg.phaseRem < 2.0 ? (Math.sin(t * 14) > 0) : true;
      sg.gM.color.copy(lt < 26 ? lampOn.g : lampOff.g);
      sg.yM.color.copy(sg.isYellow && yFlash ? lampOn.y : lampOff.y);
      sg.rM.color.copy(sg.isRed ? lampOn.r : lampOff.r); sg.aM.color.copy(lt < 26 ? lampOn.y : lampOff.y);

      if (sg.only && sg.only !== GAME.dir) return;
      // 先頭から停止線までの距離
      const dAhead = (sg.s - GAME.dir * sg.half - GAME.sHero) * GAME.dir - TRAM_HALF;
      const inX = sg.cross && dAhead < 2 && dAhead > -(sg.half * 2 + TRAM_HALF * 2);
      if (dAhead > -6 && dAhead < nearestSigDist) {
        nearestSigDist = dAhead; nearestSig = sg;
      }

      // 交差点内は30km/h制限
      if (inX && kmh > 32 && !sg.speedWarned) {
        sg.speedWarned = true;
        GAME.score = Math.max(0, GAME.score - 80);
        playFanfare(false);
        showBanner('制限30km/h超過!', `交差点速度 ${Math.round(kmh)}km/h  -80 pts`, '#f59e0b');
      } else if (Math.abs(dAhead) > 80) {
        sg.speedWarned = false;
      }

      // Mandatory Red Signal Stop -> ATS Emergency Stop (EB forced + penalty!)
      if (sg.isRed && GAME.speed > 0.25 && dAhead <= 1.2 && dAhead >= -4.5 && !sg.warned) {
        sg.warned = true;
        GAME.atsLocked = true;
        GAME.pwr = 0;
        GAME.brk = 5;
        updateLeversUI();
        GAME.score = Math.max(0, GAME.score - 300);
        playFanfare(false);
        showBanner('ATS 緊急停止!', '赤信号冒進のため強制EB  -300 pts', '#ef4444', null, 3600);
      } else if (Math.abs(dAhead) > 25) {
        sg.warned = false;
      }
    });

    // Update Signal & 30km/h Limit HUD Badge
    const sigDot = document.getElementById('sig-dot');
    const sigTxt = document.getElementById('sig-txt');
    const limBadge = document.getElementById('limit-badge');
    const speedEl = document.getElementById('speed-val');
    const nearIntersection = signals.some(sg => { if (!sg.cross) return false; const d = (sg.s - GAME.sHero) * GAME.dir; return d < 95 + sg.half + TRAM_HALF && d > -(sg.half + TRAM_HALF); });
    if (nearestSig && nearestSigDist <= 280) {
      const asp = nearestSig.isRed ? '赤 (停止)' : (nearestSig.isYellow ? '黄 (減速)' : '青 (進行)');
      sigDot.className = 'sig-dot' + (nearestSig.isRed ? ' red' : (nearestSig.isYellow ? ' yellow' : ''));
      sigTxt.textContent = `信号 ${asp} 残${Math.ceil(nearestSig.phaseRem)}s ・ ${nearestSigDist > 0 ? Math.round(nearestSigDist) + 'm' : '通過中'}`;
    } else {
      sigDot.className = 'sig-dot';
      sigTxt.textContent = '次信号: 青 (見通し良好)';
    }
    if (nearIntersection) {
      limBadge.style.display = 'inline-block';
      limBadge.classList.toggle('warn', kmh > 30);
      speedEl.classList.toggle('over', kmh > 32);
    } else {
      limBadge.style.display = 'none';
      speedEl.classList.remove('over');
    }

    // 曲線の速度制限：編成の最後部が抜けるまで有効
    const limRow = document.getElementById('lim-row');
    let zone = null, zd = 0;
    LIMIT_ZONES.forEach(z => {
      const ent = (GAME.dir > 0 ? z.s0 - GAME.sHero : GAME.sHero - z.s1) - TRAM_HALF, ext = (GAME.dir > 0 ? z.s1 - GAME.sHero : GAME.sHero - z.s0) + TRAM_HALF;
      if (ext <= 0 || ent > 260) { if (z.hit && (ext < -20 || ent > 60)) z.hit = false; return; }
      if (!zone) { zone = z; zd = ent; zone.ext = ext; }
    });
    const inZone = zone && zd <= 0;
    if (inZone && kmh > zone.kmh + 3 && !zone.hit) {
      zone.hit = true; GAME.score = Math.max(0, GAME.score - 80); playFanfare(false);
      showBanner(`制限${zone.kmh}km/h超過!`, `半径${zone.R}mの急カーブを${Math.round(kmh)}km/hで進入  -80 pts`, '#ef4444', null, 3200);
    }
    if (inZone && kmh > zone.kmh + 3) GAME.over = true;       // ATS速度照査で自動減速
    if (GAME.over && (!inZone || kmh <= zone.kmh)) GAME.over = false;
    if (zone) {
      const over = kmh > zone.kmh + (inZone ? 0.5 : 0) && (inZone || zd < Math.max(20, (GAME.speed ** 2 - (zone.kmh / 3.6) ** 2) / 1.6));
      limRow.style.display = 'flex'; limRow.className = 'lim-row' + (over ? ' over' : inZone ? ' in' : '');
      document.getElementById('lim-num').textContent = zone.kmh;
      const side = zone.left === (GAME.dir > 0) ? '左' : '右';
      document.getElementById('lim-txt').textContent = GAME.over ? 'ATS作動 自動減速中' : inZone ? `${side}急カーブ通過中 あと${Math.ceil(zone.ext)}m` : `${side}急カーブ R${zone.R}まで ${Math.round(zd)}m`;
      if (inZone && kmh > zone.kmh + 0.5) speedEl.classList.add('over'); else if (!nearIntersection) speedEl.classList.remove('over');
    } else limRow.style.display = 'none';
    const curv = Math.abs(sampleRoute(GAME.sHero + 2).heading - sampleRoute(GAME.sHero - 2).heading) / 4;
    squeal(curv > 1 / 100 && GAME.speed > 0.6 ? Math.min(0.09, 0.02 + GAME.speed * 0.011) : 0);
    { const ms = document.getElementById('mission-status'); if (GAME.sHero > 135 && ms.textContent.startsWith('すぐ左へ')) ms.textContent = '赤信号停止・交差点30km/h以下に注意！'; }
    document.getElementById('road-name').textContent = roadName(GAME.sHero);

    // Next Station Distance & Ideal-Stop Deviation Scoring
    const st = STATIONS[GAME.targetIdx];
    const signedDist = (st.s - GAME.sHero) * GAME.dir;
    document.getElementById('next-station').textContent = `${st.code} ${st.name}`;
    document.getElementById('dist-val').textContent = Math.round(signedDist);
    speedEl.textContent = Math.round(kmh);
    document.getElementById('score-val').textContent = GAME.score + ' pts';

    // Track final-approach telemetry (within 180m of station)
    if (GAME.phase === 'DRIVING' && signedDist <= 180 && signedDist >= -6) {
      if (!GAME.approach.active) {
        GAME.approach = { maxBrk: GAME.brk, abruptOps: 0, creepTime: 0, active: true };
      }
      if (GAME.brk > GAME.approach.maxBrk) GAME.approach.maxBrk = GAME.brk;
      if (signedDist > 22 && kmh < 12 && GAME.speed > 0.1) GAME.approach.creepTime += dt;
    }

    // 停止位置の目印（先頭が止まる位置に緑の枠）
    { const sp = sampleRoute(st.s + GAME.dir * TRAM_HALF, GAME.dir > 0 ? LANE_LRT_MAIN : LANE_LRT_OPP);
      stopMark.position.set(sp.x, sp.y + 0.09, sp.z); stopMark.rotation.y = sp.heading; stopMark.children[0].material.opacity = 0.42 + Math.sin(t * 5) * 0.22; }

    if (GAME.speed < 0.08 && Math.abs(signedDist) <= 5.5 && GAME.phase === 'DRIVING') {
      GAME.phase = 'STOPPED';
      const err = Math.abs(signedDist);
      const posPen = Math.min(40, Math.round(err * 9));
      const brkPen = GAME.approach.maxBrk >= 5 ? 30 : (GAME.approach.maxBrk === 4 ? 14 : 0);
      const opsPen = Math.min(18, GAME.approach.abruptOps * 6);
      const creepPen = Math.min(20, Math.round(GAME.approach.creepTime * 4));
      const idealPct = clamp(100 - posPen - brkPen - opsPen - creepPen, 10, 100);
      const pts = Math.round(idealPct * 5);
      let lbl = 'GOOD', col = '#38bdf8';
      if (idealPct >= 90) { lbl = 'PERFECT!'; col = '#f4c400'; }
      else if (idealPct >= 75) { lbl = 'GREAT!'; col = '#22c55e'; }
      else if (idealPct < 55) { lbl = 'ROUGH STOP'; col = '#f97316'; }
      GAME.score += pts; playFanfare(idealPct >= 55);
      showBanner(lbl, `${st.name} ・ 理想度 ${idealPct}点 (+${pts} pts)`, col, [
        ['停止位置誤差', `${err.toFixed(1)}m (-${posPen})`],
        ['急ブレーキ減点', GAME.approach.maxBrk >= 5 ? `EB使用 (-${brkPen})` : (GAME.approach.maxBrk === 4 ? `B4強制動 (-${brkPen})` : '滑らか (0)')],
        ['急レバー操作', `${GAME.approach.abruptOps}回 (-${opsPen})`],
        ['過低速(ノロノロ)', `${GAME.approach.creepTime.toFixed(1)}s (-${creepPen})`]
      ], 4600);
      resetApproach();
      document.getElementById('mission-status').textContent = '「ドア」を開けてください';
    } else if (GAME.phase === 'READY' && GAME.speed > 0.4) {
      GAME.phase = 'DRIVING';
      resetApproach();
      document.getElementById('mission-status').textContent = GAME.sHero < 120 ? 'すぐ左へ急カーブ！15km/h以下で' : '赤信号停止・交差点30km/h以下に注意！';
    } else if (GAME.phase === 'BOARDED') {
      GAME.boardTimer -= dt;
      if (GAME.boardTimer <= 0 && !ownBusy()) document.getElementById('mission-status').textContent = '「ドア」を閉めて発車';
    } else if (GAME.phase === 'DRIVING' && signedDist < -7) {
      const next = GAME.targetIdx + GAME.dir;
      if (next >= 0 && next < STATIONS.length) {
        GAME.targetIdx = next; resetApproach();
        showBanner('通過/オーバーラン', '次の駅で停車しましょう', '#f59e0b');
      }
    }

    // 並走車：道路のある区間だけを走り、赤信号と前の車で止まる
    trafficCars.forEach(tc => {
      let lim = 99;
      signals.forEach(sg => { if (!sg.cross || !(sg.isRed || sg.isYellow)) return; const d = (sg.s - tc.dir * 13.5 - tc.s) * tc.dir - tc.L; if (d > -1 && d < 45) lim = Math.min(lim, d); });
      trafficCars.forEach(o => { if (o === tc || o.lat !== tc.lat) return; const d = (o.s - tc.s) * tc.dir - o.L - tc.L - 1.8; if (d > -o.L - tc.L && d < 40) lim = Math.min(lim, d); });
      if (tc.lat * tc.lat > 80) { // 側道は峰町交差点の信号に従う
        const d = (OVER.c - tc.dir * 17 - tc.s) * tc.dir - tc.L; if (minePhase(t).b !== 'g' && d > -1 && d < 45) lim = Math.min(lim, d);
      }
      const want = lim < 40 ? Math.min(tc.max, Math.sqrt(Math.max(0, lim) * 4)) : tc.max;
      tc.v += clamp(want - tc.v, -5 * dt, 1.7 * dt); if (lim <= 0.2) tc.v = 0;
      tc.s += tc.dir * tc.v * dt;
      const rel = tc.s - FS;
      if (Math.abs(rel) > 420) { const ns = FS - Math.sign(rel) * (330 + Math.random() * 80); if (!trafficCars.some(o => o !== tc && o.lat === tc.lat && Math.abs(o.s - ns) < 14)) tc.s = ns; }
      const ok = tc.s > 126 && tc.s < ROUTE_LEN - 5 && isStreet(tc.s); tc.mesh.visible = ok; if (!ok) return;
      // 内側の車線は陸橋へ、外側の車線は側道へ分かれる
      const nr = clamp(1 - (Math.abs(tc.s - OVER.c) - 252) / 40, 0, 1), la = Math.abs(tc.lat) < 8 ? tc.lat * (1 - 0.25 * smooth(nr)) : tc.lat;
      const p = sampleRoute(tc.s, la);
      tc.mesh.position.set(p.x, p.y, p.z); tc.mesh.rotation.y = p.heading + (tc.dir > 0 ? 0 : Math.PI);
      tc.mesh.rotation.z = Math.atan((surfY(tc.s + 1.5, la) - surfY(tc.s - 1.5, la)) / 3) * tc.dir;
      tc.wheels.forEach(w => { w.rotation.z -= (tc.v / 0.32) * dt; });
    });
    updateMine(t, dt, FS);
    updateFlow(dt, FS); updateFlow2(dt, FS); if (FLEET) FLEET.sync(FS);
    peds.forEach(pd => {
      pd.s += pd.dir * pd.speed * dt;
      const rel = pd.s - FS; if (Math.abs(rel) > 190) pd.s = FS - Math.sign(rel) * 170;
      const ok = pd.s > 126 && !(Math.abs(pd.s - OVER.c) < 13) && pd.s < ROUTE_LEN - 5 && isStreet(pd.s); pd.mesh.visible = ok; if (!ok) return;
      const p = sampleRoute(pd.s, pd.k * (SIDEWALK + pd.off));
      pd.mesh.position.set(p.x, p.y + 0.15, p.z); pd.mesh.rotation.y = p.heading + (pd.dir > 0 ? 0 : Math.PI);
      walkPose(pd, t * 5.2 * pd.speed / (1.25 * pd.h) + pd.phase);
    });

    // Flowing Kinugawa River surface + subtle speed-based dynamic FOV for cinematic feel!
    texWater.offset.y -= dt * 0.03;
    const targetFov = WALK.on ? 62 : (GAME.camMode === 'cab' ? 58 : 42) + (GAME.speed / MAX_SPEED) * 6.0;
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
      camera.updateProjectionMatrix();
    }

    drawMinimap(pF, pOpp, GAME.targetIdx);
    if (GAME.camMode !== 'cab' && !WALK.on) controls.update();
    animateScenery(t, dt, pF);
    renderFrame(t, FS, WALK.on ? walkY(WALK.s, walkLat(WALK.s, WALK.lat)) : pHero.y);
    if (++frames === 3) BOOT.finish();
  });
})().catch(e => window.LRT_BOOT ? window.LRT_BOOT.fail(e) : console.error(e));
