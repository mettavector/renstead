import * as THREE from "three";

/**
 * Interactive 3D Nephron & Dialysis / Artificial Kidney Explorer for Renstead.
 * Bundled via esbuild into web/scene3d.bundle.js so CI stays Python-only.
 */
function createRenstead3D({ canvas, overlay, onSelectStage, onReady }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (_) {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
    } catch (err) {
      return null;
    }
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 16 / 10, 0.1, 100);
  camera.position.set(0.4, 0.8, 11.2);

  // Lighting tuned for Emerald Atlas
  const ambient = new THREE.AmbientLight(0xdffaf0, 0.85);
  const keyLight = new THREE.DirectionalLight(0xa7f3d0, 1.85);
  keyLight.position.set(6, 9, 8);
  const rimLight = new THREE.DirectionalLight(0xeab308, 1.05);
  rimLight.position.set(-7, -3, -6);
  const fillLight = new THREE.PointLight(0x34d399, 1.4, 24);
  fillLight.position.set(0, 2, 6);
  scene.add(ambient, keyLight, rimLight, fillLight);

  const root = new THREE.Group();
  scene.add(root);

  const COLORS = {
    active: 0x34d399,     // viridian
    mint: 0xa7f3d0,       // pale mint
    candidate: 0xeab308,  // warm gold
    whitespace: 0xf97316, // amber-coral highlight
    blood: 0xf47265,      // arterial coral-red
    glassDark: 0x0d261f,
    glassLight: 0xd9f2e7,
  };

  let currentTrack = "kidney";
  let selectedStageId = null;
  let theme = document.documentElement.getAttribute("data-theme") || "dark";
  let animId = 0;
  let clock = new THREE.Clock();

  // Orbit state
  let yaw = -0.22;
  let pitch = 0.14;
  let targetYaw = -0.22;
  let targetPitch = 0.14;
  let zoom = 11.2;
  let targetZoom = 11.2;
  let targetLook = new THREE.Vector3(0, 0, 0);
  let curLook = new THREE.Vector3(0, 0, 0);
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let userInteracted = false;

  // Per-track containers, anchors, animated tracers, and pulsing whitespace rings
  const tracks = {};

  function makeMat(color, opts = {}) {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: opts.roughness ?? 0.32,
      metalness: opts.metalness ?? 0.08,
      emissive: opts.emissive ?? color,
      emissiveIntensity: opts.emissiveIntensity ?? 0.14,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      transmission: opts.transmission ?? 0,
      clearcoat: opts.clearcoat ?? 0.35,
      wireframe: opts.wireframe ?? false,
    });
  }

  function addTube(group, points, radius, mat, tubularSegments = 72, radialSegments = 14) {
    const curve = new THREE.CatmullRomCurve3(points);
    const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    return { mesh, curve };
  }

  function createTracers(group, curve, count, color, speed, size = 0.075, reverse = false) {
    const geo = new THREE.SphereGeometry(size, 10, 10);
    const mat = new THREE.MeshBasicMaterial({ color });
    const list = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      group.add(m);
      list.push({ mesh: m, curve, offset: i / count, speed, reverse });
    }
    return list;
  }

  function addPulseRing(group, pos, radius, color, rot = [0, 0, 0]) {
    const geo = new THREE.TorusGeometry(radius, 0.028, 12, 48);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.copy(pos);
    ring.rotation.set(rot[0], rot[1], rot[2]);
    group.add(ring);
    return ring;
  }

  // ==================== SCENE 1: BIOLOGICAL NEPHRON ====================
  function buildKidneyScene() {
    const g = new THREE.Group();
    const tracers = [];
    const pulses = [];
    const stageMeshes = {};
    const anchors = {};

    // Subtle Cortex / Medulla divider disc
    const planeGeo = new THREE.RingGeometry(0.1, 5.2, 48);
    const planeMat = new THREE.MeshBasicMaterial({
      color: COLORS.active,
      transparent: true,
      opacity: 0.06,
      side: THREE.DoubleSide,
    });
    const divider = new THREE.Mesh(planeGeo, planeMat);
    divider.rotation.x = Math.PI / 2;
    divider.position.set(0.2, -0.35, 0);
    g.add(divider);

    // Stage 1: Renal Vasculature & Afferent/Efferent Arterioles
    const s1 = new THREE.Group();
    const inflowMat = makeMat(COLORS.blood, { emissiveIntensity: 0.22 });
    const aff = addTube(
      s1,
      [
        new THREE.Vector3(-4.4, 1.45, 0.1),
        new THREE.Vector3(-3.4, 1.5, 0.2),
        new THREE.Vector3(-2.55, 1.48, 0.05),
      ],
      0.16,
      inflowMat,
      36
    );
    addTube(
      s1,
      [
        new THREE.Vector3(-2.15, 1.85, -0.2),
        new THREE.Vector3(-1.3, 2.35, -0.55),
        new THREE.Vector3(-0.3, 2.15, -0.85),
      ],
      0.1,
      makeMat(COLORS.blood, { transparent: true, opacity: 0.55, emissiveIntensity: 0.1 }),
      30
    );
    tracers.push(...createTracers(s1, aff.curve, 5, 0xffb4a2, 0.32, 0.075));
    g.add(s1);
    stageMeshes["renal-inflow"] = s1;
    anchors["renal-inflow"] = {
      pos: new THREE.Vector3(-3.55, 1.85, 0.2),
      focus: new THREE.Vector3(-3.0, 1.4, 0),
      code: "1",
      tier: "active",
      label: "Renal Inflow",
    };

    // Stage 2: Glomerular Capillary Tuft & Bowman's Capsule (Whitespace)
    const s2 = new THREE.Group();
    const capsule = new THREE.Mesh(
      new THREE.SphereGeometry(0.86, 28, 28, 0, Math.PI * 1.65),
      makeMat(COLORS.whitespace, { transparent: true, opacity: 0.22, roughness: 0.15, emissiveIntensity: 0.2 })
    );
    capsule.position.set(-2.0, 1.42, 0);
    capsule.rotation.z = -0.5;
    s2.add(capsule);
    // Coiled glomerular capillary knot
    const glomPts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 6;
      const r = 0.36 + 0.12 * Math.sin(a * 1.7);
      glomPts.push(new THREE.Vector3(-2.0 + Math.cos(a) * r, 1.42 + Math.sin(a * 1.3) * 0.34, Math.sin(a) * r));
    }
    const glom = addTube(s2, glomPts, 0.07, makeMat(COLORS.blood, { emissiveIntensity: 0.35 }), 80, 10);
    tracers.push(...createTracers(s2, glom.curve, 6, 0xfef08a, 0.18, 0.055));
    pulses.push(addPulseRing(s2, new THREE.Vector3(-2.0, 1.42, 0), 1.04, COLORS.whitespace, [0.4, 0.2, 0]));
    g.add(s2);
    stageMeshes["glomerulus"] = s2;
    anchors["glomerulus"] = {
      pos: new THREE.Vector3(-2.0, 2.48, 0.2),
      focus: new THREE.Vector3(-2.0, 1.4, 0),
      code: "2",
      tier: "whitespace",
      label: "Glomerular Barrier",
    };

    // Stage 3: Proximal Convoluted Tubule (PCT) — Active Viridian
    const s3 = new THREE.Group();
    const pctPts = [
      new THREE.Vector3(-1.25, 1.05, 0.0),
      new THREE.Vector3(-0.75, 1.55, 0.45),
      new THREE.Vector3(-0.2, 0.95, 0.72),
      new THREE.Vector3(0.32, 1.62, 0.28),
      new THREE.Vector3(0.85, 0.92, -0.35),
      new THREE.Vector3(0.55, 0.25, 0.15),
      new THREE.Vector3(0.15, -0.3, 0.0),
    ];
    const pct = addTube(s3, pctPts, 0.2, makeMat(COLORS.active, { emissiveIntensity: 0.25, roughness: 0.24 }), 90);
    tracers.push(...createTracers(s3, pct.curve, 10, COLORS.mint, 0.22, 0.08));
    g.add(s3);
    stageMeshes["pct"] = s3;
    anchors["pct"] = {
      pos: new THREE.Vector3(0.1, 1.92, 0.55),
      focus: new THREE.Vector3(0.0, 1.0, 0.2),
      code: "3",
      tier: "active",
      label: "Proximal Tubule",
    };

    // Stage 4: Loop of Henle Countercurrent Hairpin — Active Viridian + Candidate
    const s4 = new THREE.Group();
    const henleDesc = addTube(
      s4,
      [
        new THREE.Vector3(0.15, -0.3, 0.0),
        new THREE.Vector3(0.12, -1.45, 0.12),
        new THREE.Vector3(0.18, -2.55, 0.08),
        new THREE.Vector3(0.62, -3.02, 0.0),
      ],
      0.13,
      makeMat(COLORS.active, { emissiveIntensity: 0.2, roughness: 0.28 }),
      50
    );
    const henleAsc = addTube(
      s4,
      [
        new THREE.Vector3(0.62, -3.02, 0.0),
        new THREE.Vector3(1.06, -2.55, -0.08),
        new THREE.Vector3(1.12, -1.35, -0.1),
        new THREE.Vector3(1.18, 0.45, -0.05),
      ],
      0.15,
      makeMat(0x2dd4bf, { emissiveIntensity: 0.22, roughness: 0.26 }),
      50
    );
    tracers.push(...createTracers(s4, henleDesc.curve, 7, COLORS.mint, 0.28, 0.07));
    tracers.push(...createTracers(s4, henleAsc.curve, 7, 0xfef08a, 0.28, 0.07));
    g.add(s4);
    stageMeshes["henle"] = s4;
    anchors["henle"] = {
      pos: new THREE.Vector3(0.62, -2.1, 0.35),
      focus: new THREE.Vector3(0.62, -1.8, 0),
      code: "4",
      tier: "active",
      label: "Loop of Henle",
    };

    // Stage 5: Distal Convoluted Tubule & Collecting Duct — Candidate Gold
    const s5 = new THREE.Group();
    const dctMat = makeMat(COLORS.candidate, { emissiveIntensity: 0.2, transparent: true, opacity: 0.88 });
    const dct = addTube(
      s5,
      [
        new THREE.Vector3(1.18, 0.45, -0.05),
        new THREE.Vector3(1.55, 1.25, 0.32),
        new THREE.Vector3(2.15, 0.85, 0.48),
        new THREE.Vector3(2.75, 1.25, 0.1),
        new THREE.Vector3(3.25, 0.95, 0.0),
      ],
      0.15,
      dctMat,
      54
    );
    const cd = addTube(
      s5,
      [
        new THREE.Vector3(3.25, 1.45, 0.0),
        new THREE.Vector3(3.25, -0.5, 0.0),
        new THREE.Vector3(3.25, -2.95, 0.0),
      ],
      0.21,
      dctMat,
      40
    );
    // Side collecting branches
    addTube(s5, [new THREE.Vector3(3.95, 0.2, 0.25), new THREE.Vector3(3.25, -0.15, 0)], 0.09, dctMat, 16);
    addTube(s5, [new THREE.Vector3(3.95, -1.1, -0.25), new THREE.Vector3(3.25, -1.45, 0)], 0.09, dctMat, 16);
    tracers.push(...createTracers(s5, dct.curve, 6, 0xfef08a, 0.22, 0.07));
    tracers.push(...createTracers(s5, cd.curve, 7, 0xfef08a, 0.2, 0.075));
    g.add(s5);
    stageMeshes["distal-raas"] = s5;
    anchors["distal-raas"] = {
      pos: new THREE.Vector3(3.25, 1.78, 0.25),
      focus: new THREE.Vector3(2.6, 0.2, 0),
      code: "5",
      tier: "candidate",
      label: "Distal & RAAS",
    };

    return { group: g, tracers, pulses, stageMeshes, anchors };
  }

  // ==================== SCENE 2: DIALYSIS & ARTIFICIAL KIDNEY ====================
  function buildDialysisScene() {
    const g = new THREE.Group();
    const tracers = [];
    const pulses = [];
    const stageMeshes = {};
    const anchors = {};

    // Stage A: Patient Multi-Pool Compartment (Candidate Gold)
    const sA = new THREE.Group();
    const outerPool = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 28, 28),
      makeMat(COLORS.candidate, { transparent: true, opacity: 0.22, roughness: 0.15, emissiveIntensity: 0.18 })
    );
    outerPool.position.set(-3.4, 0.85, 0);
    const innerPool = new THREE.Mesh(
      new THREE.SphereGeometry(0.52, 24, 24),
      makeMat(COLORS.candidate, { emissiveIntensity: 0.3 })
    );
    innerPool.position.set(-3.4, 0.85, 0);
    sA.add(outerPool, innerPool);
    g.add(sA);
    stageMeshes["patient-kinetics"] = sA;
    anchors["patient-kinetics"] = {
      pos: new THREE.Vector3(-3.4, 2.02, 0.2),
      focus: new THREE.Vector3(-3.4, 0.85, 0),
      code: "A",
      tier: "candidate",
      label: "Patient Kinetics",
    };

    // Stage B: AV Fistula / Vascular Access Loop (Active Viridian)
    const sB = new THREE.Group();
    const avCurve = addTube(
      sB,
      [
        new THREE.Vector3(-3.65, -0.05, 0.1),
        new THREE.Vector3(-3.65, -1.25, 0.35),
        new THREE.Vector3(-2.75, -1.45, 0.25),
        new THREE.Vector3(-2.55, -0.5, 0.0),
      ],
      0.13,
      makeMat(COLORS.active, { emissiveIntensity: 0.25 }),
      42
    );
    tracers.push(...createTracers(sB, avCurve.curve, 6, 0xffb4a2, 0.35, 0.07));
    g.add(sB);
    stageMeshes["av-access"] = sB;
    anchors["av-access"] = {
      pos: new THREE.Vector3(-3.2, -1.78, 0.35),
      focus: new THREE.Vector3(-3.1, -1.0, 0.1),
      code: "B",
      tier: "active",
      label: "AV Access",
    };

    // Stage C: Blood Pump & FDA Nozzle Header (Active Viridian)
    const sC = new THREE.Group();
    const pumpHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.34, 32),
      makeMat(COLORS.active, { transparent: true, opacity: 0.38, emissiveIntensity: 0.22 })
    );
    pumpHousing.rotation.x = Math.PI / 2;
    pumpHousing.position.set(-1.35, 1.05, 0);
    const rotor = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.06, 12, 24),
      makeMat(COLORS.blood, { emissiveIntensity: 0.3 })
    );
    rotor.position.set(-1.35, 1.05, 0);
    // Tapered FDA Nozzle cone entering dialyzer
    const nozzle = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.72, 24),
      makeMat(COLORS.active, { emissiveIntensity: 0.25 })
    );
    nozzle.rotation.z = -Math.PI / 2;
    nozzle.position.set(-0.25, 1.05, 0);
    const arterialLine = addTube(
      sC,
      [
        new THREE.Vector3(-2.55, -0.5, 0.0),
        new THREE.Vector3(-2.15, 0.85, 0.1),
        new THREE.Vector3(-1.35, 1.05, 0.0),
        new THREE.Vector3(-0.05, 1.05, 0.0),
        new THREE.Vector3(0.7, 1.45, 0.0),
      ],
      0.1,
      makeMat(COLORS.blood, { emissiveIntensity: 0.24 }),
      48
    );
    tracers.push(...createTracers(sC, arterialLine.curve, 8, 0xffb4a2, 0.38, 0.07));
    sC.add(pumpHousing, rotor, nozzle);
    g.add(sC);
    stageMeshes["hemolysis-cfd"] = sC;
    anchors["hemolysis-cfd"] = {
      pos: new THREE.Vector3(-1.15, 1.92, 0.2),
      focus: new THREE.Vector3(-1.1, 1.05, 0),
      code: "C",
      tier: "active",
      label: "Pump & Nozzle",
    };

    // Stage D: Hollow-Fiber Countercurrent Dialyzer Core (Active Viridian + Fouling Whitespace Halo)
    const sD = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.88, 0.88, 3.1, 32, 1, true),
      makeMat(COLORS.active, { transparent: true, opacity: 0.18, roughness: 0.12, emissiveIntensity: 0.16 })
    );
    shell.position.set(0.95, 0.0, 0);
    const capTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.88, 0.32, 32),
      makeMat(COLORS.active, { emissiveIntensity: 0.22 })
    );
    capTop.position.set(0.95, 1.65, 0);
    const capBot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.88, 0.72, 0.32, 32),
      makeMat(COLORS.active, { emissiveIntensity: 0.22 })
    );
    capBot.position.set(0.95, -1.65, 0);
    sD.add(shell, capTop, capBot);

    // Bundle of 13 internal hollow fibers
    const fiberMat = makeMat(COLORS.blood, { transparent: true, opacity: 0.65, emissiveIntensity: 0.18 });
    const ringOffsets = [[0, 0]];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ringOffsets.push([Math.cos(a) * 0.36, Math.sin(a) * 0.36]);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      ringOffsets.push([Math.cos(a) * 0.62, Math.sin(a) * 0.62]);
    }
    ringOffsets.forEach(([ox, oz], idx) => {
      const f = addTube(
        sD,
        [new THREE.Vector3(0.95 + ox, 1.48, oz), new THREE.Vector3(0.95 + ox, -1.48, oz)],
        0.036,
        fiberMat,
        12,
        8
      );
      if (idx < 5) {
        // Blood flowing DOWN inside fibers
        tracers.push(...createTracers(sD, f.curve, 2, 0xffb4a2, 0.35 + idx * 0.03, 0.055));
      } else if (idx < 10) {
        // Dialysate flowing UP countercurrently
        tracers.push(...createTracers(sD, f.curve, 2, COLORS.mint, 0.32 + (idx - 5) * 0.03, 0.055, true));
      }
    });

    // Venous cleaned blood return to patient
    const venous = addTube(
      sD,
      [
        new THREE.Vector3(0.95, -1.78, 0),
        new THREE.Vector3(0.65, -2.25, 0.1),
        new THREE.Vector3(-1.4, -2.2, 0.2),
        new THREE.Vector3(-2.75, -1.45, 0.25),
      ],
      0.1,
      makeMat(COLORS.active, { emissiveIntensity: 0.25 }),
      48
    );
    tracers.push(...createTracers(sD, venous.curve, 7, COLORS.mint, 0.32, 0.068));
    pulses.push(addPulseRing(sD, new THREE.Vector3(0.95, 0, 0), 1.04, COLORS.whitespace, [Math.PI / 2, 0, 0]));
    g.add(sD);
    stageMeshes["dialyzer-core"] = sD;
    anchors["dialyzer-core"] = {
      pos: new THREE.Vector3(0.95, 2.15, 0.2),
      focus: new THREE.Vector3(0.95, 0, 0),
      code: "D",
      tier: "active",
      label: "Hollow-Fiber Core",
    };

    // Stage E: Closed-Loop Sorbent Regeneration & Bioartificial Bioreactor (Whitespace)
    const sE = new THREE.Group();
    const sorbent = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 1.55, 28),
      makeMat(COLORS.candidate, { transparent: true, opacity: 0.32, emissiveIntensity: 0.22 })
    );
    sorbent.position.set(3.25, -0.45, 0);
    // Bioartificial nanopore + living cell wafer above sorbent
    const wafer = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.26, 0.85),
      makeMat(COLORS.whitespace, { transparent: true, opacity: 0.42, emissiveIntensity: 0.28 })
    );
    wafer.position.set(3.25, 0.95, 0);
    sE.add(sorbent, wafer);

    // Closed-loop dialysate loop connecting dialyzer <-> sorbent/bioreactor
    const spentDial = addTube(
      sE,
      [
        new THREE.Vector3(1.82, 1.15, 0),
        new THREE.Vector3(2.6, 1.3, 0.1),
        new THREE.Vector3(3.25, 1.1, 0),
        new THREE.Vector3(3.25, 0.35, 0),
      ],
      0.075,
      makeMat(COLORS.candidate, { emissiveIntensity: 0.22 }),
      36
    );
    const cleanDial = addTube(
      sE,
      [
        new THREE.Vector3(3.25, -1.25, 0),
        new THREE.Vector3(3.0, -1.75, -0.1),
        new THREE.Vector3(2.15, -1.65, 0),
        new THREE.Vector3(1.82, -1.15, 0),
      ],
      0.075,
      makeMat(COLORS.active, { emissiveIntensity: 0.22 }),
      36
    );
    tracers.push(...createTracers(sE, spentDial.curve, 5, 0xfef08a, 0.26, 0.06));
    tracers.push(...createTracers(sE, cleanDial.curve, 5, COLORS.mint, 0.26, 0.06));
    pulses.push(addPulseRing(sE, new THREE.Vector3(3.25, 0.95, 0), 0.82, COLORS.whitespace, [Math.PI / 2, 0.2, 0]));
    g.add(sE);
    stageMeshes["sorbent-bio"] = sE;
    anchors["sorbent-bio"] = {
      pos: new THREE.Vector3(3.25, 1.72, 0.2),
      focus: new THREE.Vector3(3.15, 0.2, 0),
      code: "E",
      tier: "whitespace",
      label: "Sorbent & Bioreactor",
    };

    return { group: g, tracers, pulses, stageMeshes, anchors };
  }

  // ==================== SCENE 3: BIOARTIFICIAL & MINIATURIZED KIDNEY ====================
  function buildBioartificialScene() {
    const g = new THREE.Group();
    const tracers = [];
    const pulses = [];
    const stageMeshes = {};
    const anchors = {};

    // Translucent implantable cartridge chassis outline (compact coffee-cup scale housing)
    const chassisGeo = new THREE.BoxGeometry(4.9, 3.65, 2.15);
    const chassisEdges = new THREE.EdgesGeometry(chassisGeo);
    const chassisWire = new THREE.LineSegments(
      chassisEdges,
      new THREE.LineBasicMaterial({ color: COLORS.active, transparent: true, opacity: 0.28 })
    );
    chassisWire.position.set(0.25, -0.05, 0);
    g.add(chassisWire);

    const chassisGlass = new THREE.Mesh(
      chassisGeo,
      makeMat(COLORS.glassDark, { transparent: true, opacity: 0.12, roughness: 0.15, emissive: COLORS.active, emissiveIntensity: 0.06 })
    );
    chassisGlass.position.set(0.25, -0.05, 0);
    g.add(chassisGlass);

    // Stage I: Pumpless Arterial Inflow & Iliac Anastomosis (Active Viridian)
    const s1 = new THREE.Group();
    const inflow = addTube(
      s1,
      [
        new THREE.Vector3(-4.15, 0.95, 0.15),
        new THREE.Vector3(-3.25, 1.05, 0.2),
        new THREE.Vector3(-2.3, 1.02, 0.05),
        new THREE.Vector3(-1.45, 0.95, 0.0),
      ],
      0.16,
      makeMat(COLORS.blood, { emissiveIntensity: 0.26 }),
      42
    );
    const flange = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.14, 24),
      makeMat(COLORS.active, { emissiveIntensity: 0.24, metalness: 0.35 })
    );
    flange.rotation.z = Math.PI / 2;
    flange.position.set(-2.18, 1.0, 0.04);
    s1.add(flange);
    tracers.push(...createTracers(s1, inflow.curve, 6, 0xffb4a2, 0.34, 0.075));
    g.add(s1);
    stageMeshes["bio-inflow"] = s1;
    anchors["bio-inflow"] = {
      pos: new THREE.Vector3(-3.35, 1.62, 0.25),
      focus: new THREE.Vector3(-2.8, 0.95, 0),
      code: "I",
      tier: "active",
      label: "Pumpless Inflow",
    };

    // Stage II: Silicon Nanopore / MEMS Hemofilter Stack (Whitespace)
    const s2 = new THREE.Group();
    const waferMat = makeMat(COLORS.mint, { transparent: true, opacity: 0.45, emissive: COLORS.active, emissiveIntensity: 0.24, roughness: 0.15, metalness: 0.3 });
    for (let i = 0; i < 5; i++) {
      const y = 1.42 - i * 0.24;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.07, 1.35), waferMat);
      plate.position.set(-0.35, y, 0);
      s2.add(plate);
      // Glowing slit-pore strips on each silicon wafer
      const slit = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 0.015, 0.95),
        new THREE.MeshBasicMaterial({ color: COLORS.whitespace, transparent: true, opacity: 0.48 })
      );
      slit.position.set(-0.35, y + 0.045, 0);
      s2.add(slit);
    }
    const filterFlow = addTube(
      s2,
      [
        new THREE.Vector3(-1.45, 0.95, 0.0),
        new THREE.Vector3(-0.35, 0.95, 0.28),
        new THREE.Vector3(0.75, 0.95, 0.0),
      ],
      0.08,
      makeMat(COLORS.blood, { transparent: true, opacity: 0.72, emissiveIntensity: 0.25 }),
      28
    );
    tracers.push(...createTracers(s2, filterFlow.curve, 5, 0xfef08a, 0.32, 0.06));
    pulses.push(addPulseRing(s2, new THREE.Vector3(-0.35, 0.95, 0), 1.18, COLORS.whitespace, [Math.PI / 2, 0.15, 0]));
    g.add(s2);
    stageMeshes["nanopore-filter"] = s2;
    anchors["nanopore-filter"] = {
      pos: new THREE.Vector3(-0.35, 2.08, 0.25),
      focus: new THREE.Vector3(-0.35, 0.95, 0),
      code: "II",
      tier: "whitespace",
      label: "Nanopore Filter",
    };

    // Stage III: Microfluidic Shear & Thrombosis Manifold (Active Viridian)
    const s3 = new THREE.Group();
    const header = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.46, 0.85, 24),
      makeMat(COLORS.active, { transparent: true, opacity: 0.46, emissiveIntensity: 0.26 })
    );
    header.rotation.z = Math.PI / 2;
    header.position.set(1.25, 0.95, 0);
    s3.add(header);
    const microLoop = addTube(
      s3,
      [
        new THREE.Vector3(0.75, 0.95, 0.0),
        new THREE.Vector3(1.55, 0.95, 0.35),
        new THREE.Vector3(2.15, 0.35, 0.2),
        new THREE.Vector3(2.15, -0.85, 0.0),
        new THREE.Vector3(1.55, -1.15, 0.0),
      ],
      0.095,
      makeMat(COLORS.active, { emissiveIntensity: 0.28 }),
      44
    );
    tracers.push(...createTracers(s3, microLoop.curve, 7, COLORS.mint, 0.36, 0.065));
    g.add(s3);
    stageMeshes["micro-thrombosis"] = s3;
    anchors["micro-thrombosis"] = {
      pos: new THREE.Vector3(1.75, 1.55, 0.3),
      focus: new THREE.Vector3(1.4, 0.5, 0),
      code: "III",
      tier: "active",
      label: "Microfluidic Shear",
    };

    // Stage IV: Living Renal Tubule Cell (RPTEC) Bioreactor (Whitespace)
    const s4 = new THREE.Group();
    const bioChamber = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 1.25, 1.45),
      makeMat(COLORS.active, { transparent: true, opacity: 0.18, roughness: 0.15, emissiveIntensity: 0.2 })
    );
    bioChamber.position.set(-0.2, -0.92, 0);
    s4.add(bioChamber);
    // Rows of glowing living epithelial cell clusters inside bioreactor
    const cellGeo = new THREE.SphereGeometry(0.11, 12, 12);
    const cellMat = makeMat(COLORS.active, { emissive: COLORS.mint, emissiveIntensity: 0.45, roughness: 0.2 });
    for (let ix = -2; ix <= 2; ix++) {
      for (let iz = -1; iz <= 1; iz++) {
        const cell = new THREE.Mesh(cellGeo, cellMat);
        cell.position.set(-0.2 + ix * 0.38, -0.92 + ((ix + iz) % 2) * 0.18, iz * 0.38);
        s4.add(cell);
      }
    }
    // Filtrate drop tubes feeding upper nanopore filter -> lower living cell bioreactor
    for (const xOff of [-0.9, -0.35, 0.2]) {
      const drop = addTube(
        s4,
        [new THREE.Vector3(xOff, 0.42, 0), new THREE.Vector3(xOff, -0.32, 0)],
        0.048,
        makeMat(COLORS.mint, { transparent: true, opacity: 0.72, emissiveIntensity: 0.25 }),
        14,
        8
      );
      tracers.push(...createTracers(s4, drop.curve, 2, 0xfef08a, 0.35, 0.05));
    }
    pulses.push(addPulseRing(s4, new THREE.Vector3(-0.2, -0.92, 0), 1.26, COLORS.whitespace, [Math.PI / 2, -0.18, 0]));
    g.add(s4);
    stageMeshes["cell-bioreactor"] = s4;
    anchors["cell-bioreactor"] = {
      pos: new THREE.Vector3(-0.2, -2.05, 0.35),
      focus: new THREE.Vector3(-0.2, -0.92, 0),
      code: "IV",
      tier: "whitespace",
      label: "RPTEC Bioreactor",
    };

    // Stage V: UF Control, Sorbent Polishing & Bladder Drainage (Candidate Gold)
    const s5 = new THREE.Group();
    const valve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.88, 24),
      makeMat(COLORS.candidate, { transparent: true, opacity: 0.42, emissiveIntensity: 0.25 })
    );
    valve.position.set(3.25, -0.85, 0);
    s5.add(valve);
    const drain = addTube(
      s5,
      [
        new THREE.Vector3(0.95, -1.05, 0),
        new THREE.Vector3(2.2, -1.05, 0.1),
        new THREE.Vector3(3.25, -0.85, 0),
        new THREE.Vector3(3.25, -2.25, 0),
      ],
      0.085,
      makeMat(COLORS.candidate, { emissiveIntensity: 0.25 }),
      36
    );
    const venousReturn = addTube(
      s5,
      [
        new THREE.Vector3(-1.35, -1.15, 0),
        new THREE.Vector3(-2.55, -1.15, -0.15),
        new THREE.Vector3(-4.15, -1.05, -0.15),
      ],
      0.14,
      makeMat(COLORS.active, { emissiveIntensity: 0.24 }),
      32
    );
    tracers.push(...createTracers(s5, drain.curve, 6, 0xfef08a, 0.28, 0.065));
    tracers.push(...createTracers(s5, venousReturn.curve, 5, COLORS.mint, 0.32, 0.072));
    g.add(s5);
    stageMeshes["wearable-drain"] = s5;
    anchors["wearable-drain"] = {
      pos: new THREE.Vector3(3.35, -0.15, 0.25),
      focus: new THREE.Vector3(2.8, -0.95, 0),
      code: "V",
      tier: "candidate",
      label: "UF & Drainage",
    };

    return { group: g, tracers, pulses, stageMeshes, anchors };
  }

  tracks.kidney = buildKidneyScene();
  tracks.dialysis = buildDialysisScene();
  tracks.bioartificial = buildBioartificialScene();
  root.add(tracks.kidney.group);
  root.add(tracks.dialysis.group);
  root.add(tracks.bioartificial.group);
  tracks.dialysis.group.visible = false;
  tracks.bioartificial.group.visible = false;

  // Build clickable 2D pin DOM elements over canvas
  let pins = {};
  function rebuildPins() {
    overlay.innerHTML = "";
    pins = {};
    const tr = tracks[currentTrack];
    for (const [id, info] of Object.entries(tr.anchors)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pin-3d tier-${info.tier}`;
      btn.dataset.stageId = id;
      btn.innerHTML = `<span class="pin-code">${info.code}</span><span class="pin-name">${info.label}</span>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        selectStage(id);
        onSelectStage?.(id);
      };
      overlay.appendChild(btn);
      pins[id] = btn;
    }
    syncPinSelection();
  }

  function syncPinSelection() {
    for (const [id, btn] of Object.entries(pins)) {
      btn.classList.toggle("active", id === selectedStageId);
    }
  }

  function selectStage(stageId) {
    selectedStageId = stageId;
    const tr = tracks[currentTrack];
    if (stageId && tr.anchors[stageId]) {
      targetLook.copy(tr.anchors[stageId].focus).multiplyScalar(0.35);
      targetZoom = 9.6;
    } else {
      targetLook.set(0, 0, 0);
      targetZoom = 11.2;
    }
    syncPinSelection();
  }

  function setTrack(trackId) {
    if (!tracks[trackId] || trackId === currentTrack) return;
    tracks[currentTrack].group.visible = false;
    currentTrack = trackId;
    tracks[currentTrack].group.visible = true;
    selectedStageId = null;
    targetLook.set(0, 0, 0);
    targetZoom = 11.2;
    targetYaw = -0.22;
    targetPitch = 0.14;
    rebuildPins();
  }

  function resetView() {
    userInteracted = false;
    selectedStageId = null;
    targetYaw = -0.22;
    targetPitch = 0.14;
    targetZoom = 11.2;
    targetLook.set(0, 0, 0);
    syncPinSelection();
  }

  function setTheme(nextTheme) {
    theme = nextTheme;
    ambient.intensity = theme === "light" ? 1.25 : 0.85;
    keyLight.intensity = theme === "light" ? 1.45 : 1.85;
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(280, rect.width);
    const h = Math.max(260, rect.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // Pointer orbit controls
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    userInteracted = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    targetYaw += dx * 0.0075;
    targetPitch = Math.max(-0.85, Math.min(0.85, targetPitch + dy * 0.0065));
  });
  const endDrag = () => {
    dragging = false;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      targetZoom = Math.max(6.8, Math.min(15.5, targetZoom + e.deltaY * 0.006));
    },
    { passive: false }
  );

  const projVec = new THREE.Vector3();
  function animate() {
    animId = requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const elapsed = clock.elapsedTime;

    if (!dragging && !userInteracted) {
      targetYaw = -0.22 + Math.sin(elapsed * 0.32) * 0.24;
    }

    yaw += (targetYaw - yaw) * 0.08;
    pitch += (targetPitch - pitch) * 0.08;
    zoom += (targetZoom - zoom) * 0.08;
    curLook.lerp(targetLook, 0.08);

    camera.position.set(
      curLook.x + Math.sin(yaw) * Math.cos(pitch) * zoom,
      curLook.y + Math.sin(pitch) * zoom,
      curLook.z + Math.cos(yaw) * Math.cos(pitch) * zoom
    );
    camera.lookAt(curLook);

    const tr = tracks[currentTrack];
    // Animate flow tracers
    for (const item of tr.tracers) {
      let u = (elapsed * item.speed + item.offset) % 1;
      if (item.reverse) u = 1 - u;
      item.curve.getPointAt(u, item.mesh.position);
    }
    // Pulse research whitespace halos
    for (const ring of tr.pulses) {
      const s = 1 + Math.sin(elapsed * 2.8) * 0.09;
      ring.scale.set(s, s, s);
      ring.material.opacity = 0.42 + Math.sin(elapsed * 2.8) * 0.26;
    }

    renderer.render(scene, camera);

    // Project 3D anchors to 2D overlay pin positions
    const rect = canvas.getBoundingClientRect();
    for (const [id, info] of Object.entries(tr.anchors)) {
      const btn = pins[id];
      if (!btn) continue;
      projVec.copy(info.pos).project(camera);
      if (projVec.z > 1) {
        btn.style.opacity = "0";
        continue;
      }
      const x = (projVec.x * 0.5 + 0.5) * rect.width;
      const y = (-projVec.y * 0.5 + 0.5) * rect.height;
      btn.style.opacity = "1";
      btn.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  window.addEventListener("resize", resize);
  rebuildPins();
  resize();
  setTheme(theme);
  animate();
  onReady?.();

  return {
    setTrack,
    selectStage,
    resetView,
    setTheme,
    zoomBy(delta) {
      targetZoom = Math.max(6.8, Math.min(15.5, targetZoom + delta));
    },
    destroy() {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      renderer.dispose();
    },
  };
}

window.createRenstead3D = createRenstead3D;
