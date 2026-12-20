/* ============================================================
   Anatomy Explorer — High-Performance 3D Human Anatomy Atlas.

   Geometry: BodyParts3D (© 2008 DBCLS, CC BY-SA 2.1 JP), converted
   to Draco-compressed GLB. Real-time 60 FPS spatial raycasting,
   virtual-scrolled structure list (handles 1000+ items without DOM
   bloat), search token pre-index, shared system materials, raycast
   suppression during OrbitControls drag, pill region filters, and
   rich clinical ontology with innervation, blood supply, and relations.
   ============================================================ */

import { anatomyService, ANATOMICAL_REGIONS, stemWord } from '../lib/anatomy-data.js';

const VIEW_HINT = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  ? 'Drag to rotate · pinch to zoom · two-finger drag to pan'
  : 'Left-drag to rotate · scroll to zoom · right-drag to pan';

const ROOT  = import.meta.env?.BASE_URL ?? '/';
const BASE  = `${ROOT}anatomy/`.replace(/\/{2,}/g, '/');
const DRACO = `${ROOT}draco/`.replace(/\/{2,}/g, '/');
const BG_KEY = 'toolbox.anatomy.background';

/* ── virtual scroller ──────────────────────────────────────── */

/**
 * Lightweight virtual scroller.  Only the visible rows (plus a small
 * overscan buffer) are in the DOM at any time; the rest is filled by a
 * single transparent spacer element so the scrollbar stays correct.
 *
 * Usage:
 *   const vs = new VirtualScroller(containerEl, itemHeight, renderRow);
 *   vs.setItems(array);          // initial population or filter update
 *   vs.scrollToId('FMA12345');   // scroll a particular id into view
 */
class VirtualScroller {
  constructor(container, itemHeight, renderRow) {
    this._el        = container;
    this._ih        = itemHeight;
    this._render    = renderRow;
    this._items     = [];
    this._pool      = [];  // recycled DOM nodes
    this._nodes     = new Map(); // index → DOM node
    this._overscan  = 4;

    this._spacer    = document.createElement('div');
    this._spacer.style.cssText = 'pointer-events:none;';
    this._el.appendChild(this._spacer);

    this._el.addEventListener('scroll', () => this._update(), { passive: true });
  }

  setItems(items) {
    this._items = items;
    // clear existing rendered nodes
    for (const [, node] of this._nodes) this._recycle(node);
    this._nodes.clear();
    this._spacer.style.height = `${items.length * this._ih}px`;
    this._update();
  }

  _update() {
    const scrollTop = this._el.scrollTop;
    const height    = this._el.clientHeight;
    const start = Math.max(0, Math.floor(scrollTop / this._ih) - this._overscan);
    const end   = Math.min(this._items.length, Math.ceil((scrollTop + height) / this._ih) + this._overscan);

    // remove nodes scrolled out of view
    for (const [i, node] of this._nodes) {
      if (i < start || i >= end) {
        this._recycle(node);
        this._nodes.delete(i);
      }
    }

    // create/update nodes now in view
    for (let i = start; i < end; i++) {
      if (this._nodes.has(i)) continue;
      const node = this._acquire();
      node.style.position  = 'absolute';
      node.style.top       = `${i * this._ih}px`;
      node.style.width     = '100%';
      this._render(node, this._items[i], i);
      this._el.appendChild(node);
      this._nodes.set(i, node);
    }
  }

  _acquire() {
    return this._pool.length ? this._pool.pop() : document.createElement('div');
  }

  _recycle(node) {
    node.remove();
    this._pool.push(node);
  }

  scrollToId(id) {
    const idx = this._items.findIndex(s => s.id === id);
    if (idx === -1) return;
    this._el.scrollTop = Math.max(0, idx * this._ih - 40);
  }

  markSelected(id) {
    for (const [i, node] of this._nodes) {
      const item = this._items[i];
      node.firstChild?.classList.toggle('is-selected', item?.id === id);
    }
  }
}

/* ── search index ──────────────────────────────────────────── */

/**
 * Pre-built token index for fast O(1) filtered lookup.
 * Built once after the structure list is loaded; each search hit is a
 * pre-lowercased concatenation of the structure name + common name so
 * we don't call anatomyService.getDetail() on every keystroke.
 */
function buildSearchIndex(structures) {
  return structures.map(s => {
    const detail = anatomyService.getDetail(s.name, s.system);
    return {
      ...s,
      _idx: `${s.name} ${detail.commonName || ''}`.toLowerCase(),
      // index.json carries a region measured from the geometry; the
      // name-based guess is only a fallback for older catalogs.
      _region: s.region || detail.region,
    };
  });
}

const regionLabel = id => ANATOMICAL_REGIONS.find(r => r.id === id)?.label ?? id;

/* ── main export ───────────────────────────────────────────── */

export default {
  async render(container) {
    this._alive = true;

    container.innerHTML = `
      <div class="t3d-loading"><div class="t3d-spinner"></div><p>Loading the anatomy viewer…</p></div>`;

    let THREE, Viewer3D, GLTFLoader, DRACOLoader, index, withTissueShading, tissueLook, tintFor, shadeFor;
    try {
      const [viewerMod, gltfMod, dracoMod, indexRes, matMod, tintMod] = await Promise.all([
        import('../lib/viewer3d.js'),
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/loaders/DRACOLoader.js'),
        fetch(`${BASE}index.json`),
        import('../lib/render-materials.js'),
        import('../lib/anatomy-tints.js'),
      ]);
      ({ Viewer3D, THREE } = viewerMod);
      ({ withTissueShading, tissueLook } = matMod);
      ({ tintFor, shadeFor } = tintMod);
      ({ GLTFLoader }      = gltfMod);
      ({ DRACOLoader }     = dracoMod);
      if (!indexRes.ok) throw new Error(`anatomy index missing (HTTP ${indexRes.status})`);
      index = await indexRes.json();
    } catch (err) {
      container.innerHTML = `<div class="no-results">
        <p class="no-results-title">Could not start the anatomy viewer</p>
        <p class="no-results-text">${err.message}</p></div>`;
      return;
    }
    if (!this._alive) return;

    const systemKeys = Object.keys(index.systems).sort(
      (a, b) => index.systems[a].order - index.systems[b].order,
    );
    const byId = new Map(index.structures.map(s => [s.id, s]));
    const hex  = c => '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    const kb   = b => b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;

    /* ── shared materials (one per system instead of one per mesh) ── */
    // Populated lazily when a system is loaded; avoids cloning materials
    // per mesh which explodes WebGL draw calls with 900+ structures.
    const systemMats   = {};   // key → THREE.MeshStandardMaterial (base)
    const hoverMat     = {};   // key → THREE.MeshStandardMaterial (under the pointer)
    const highlightMat = {};   // key → THREE.MeshStandardMaterial (selected)
    const allMats = () => [systemMats, hoverMat, highlightMat].flatMap(Object.values);

    /* ── layout ──────────────────────────────────────────────────── */

    container.innerHTML = `
      <div class="t3d">
        <aside class="t3d-panel">
          <section class="t3d-block">
            <h3 class="t3d-h">Systems</h3>
            <div id="an-systems" class="t3d-toggles"></div>
            <p class="biz-hint">Each system downloads on demand the first time you toggle it.</p>
          </section>

          <section class="t3d-block">
            <h3 class="t3d-h">Display &amp; Cut Plane</h3>
            <label class="t3d-slider-row"><span>Opacity</span>
              <input type="range" id="an-opacity" min="15" max="100" value="100" class="tool-range">
              <output id="an-opacity-out">100%</output></label>
            <label class="tool-checkbox"><input type="checkbox" id="an-isolate"> <span>Isolate selection</span></label>
            <div class="an-bg-row">
              <span class="tool-label" style="margin:0; font-size:0.75rem;">Background</span>
              <div class="btn-group t3d-seg" id="an-bg" role="group" aria-label="Background">
                <button class="btn btn-sm" data-bg="black" aria-pressed="false">Black</button>
                <button class="btn btn-sm" data-bg="white" aria-pressed="false">White</button>
              </div>
            </div>

            <div style="margin-top:10px;">
              <span class="tool-label" style="margin-bottom:4px; font-size:0.75rem;">Cross-section Plane:</span>
              <div class="btn-group t3d-seg" id="an-plane">
                <button class="btn btn-sm is-active" data-plane="none">Off</button>
                <button class="btn btn-sm" data-plane="z">Coronal</button>
                <button class="btn btn-sm" data-plane="x">Sagittal</button>
                <button class="btn btn-sm" data-plane="y">Axial</button>
              </div>
              <label class="t3d-slider-row" id="an-plane-row" hidden style="margin-top:6px;"><span>Depth</span>
                <input type="range" id="an-plane-pos" min="0" max="100" value="50" class="tool-range">
                <output id="an-plane-out">50%</output></label>
              <label class="tool-checkbox" id="an-flip-row" hidden>
                <input type="checkbox" id="an-flip"> <span>Flip side</span></label>
            </div>
          </section>

          <section class="t3d-block">
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:6px;">
              <h3 class="t3d-h" style="margin:0;">Structures</h3>
              <span id="an-count" class="t3d-count"></span>
            </div>

            <!-- Pill region filters -->
            <div id="an-region-pills" class="an-pill-filters" style="display:flex; flex-wrap:wrap; gap:4px; margin-bottom:6px;">
              ${ANATOMICAL_REGIONS.map((r, i) =>
                `<button class="an-pill${i === 0 ? ' is-active' : ''}" data-region="${r.id}">${r.label}</button>`
              ).join('')}
            </div>

            <input type="text" id="an-filter" class="tool-input t3d-filter"
                   placeholder="Search structures, organs, bones…"
                   autocomplete="off" spellcheck="false">
            <!-- Virtual-scrolled list: position:relative so absolute children work -->
            <div id="an-list" class="t3d-list" style="position:relative; overflow-y:auto;"></div>
          </section>
        </aside>

        <div class="t3d-stage">
          <div class="t3d-canvas" id="an-canvas" style="position:relative;">
            <div class="an-progress" id="an-progress" hidden><span id="an-progress-text"></span></div>
            <!-- In-viewport Clinical HUD Badge -->
            <div class="an-render-badge" id="an-render-badge" style="display:none;"></div>
            <div class="an-focus" id="an-focus" hidden></div>
          </div>

          <div class="t3d-toolbar">
            <div class="btn-group t3d-seg" id="an-views">
              <button class="btn btn-sm" data-view="front">Front</button>
              <button class="btn btn-sm" data-view="back">Back</button>
              <button class="btn btn-sm" data-view="left">Left</button>
              <button class="btn btn-sm" data-view="right">Right</button>
              <button class="btn btn-sm" data-view="top">Top</button>
              <button class="btn btn-sm is-active" data-view="iso">3/4</button>
            </div>
            <div class="t3d-toolbar-right">
              <label class="tool-checkbox"><input type="checkbox" id="an-spin"> <span>Spin</span></label>
              <button class="btn btn-sm" id="an-hide">Hide selected</button>
              <button class="btn btn-sm" id="an-reset">Reset</button>
            </div>
          </div>

          <!-- Structured Clinical Information Panel -->
          <div class="t3d-info" id="an-info" style="max-height:38vh; overflow-y:auto;">
            <div class="t3d-info-empty">
              <strong>Click any anatomical structure in 3D to explore</strong>
              <span>${VIEW_HINT}</span>
            </div>
          </div>

          <p class="an-credit">Model: <a href="https://lifesciencedb.jp/bp3d/" target="_blank" rel="noopener">BodyParts3D</a>,
            © 2008 Database Center for Life Science (DBCLS), licensed
            <a href="https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en" target="_blank" rel="noopener">CC BY-SA 2.1 JP</a>.
            Ontology mapped to Terminologia Anatomica &amp; Foundational Model of Anatomy (FMA).</p>
        </div>
      </div>`;

    /* ── scene ───────────────────────────────────────────────────── */

    const mount  = container.querySelector('#an-canvas');
    // The same renderer as the Container Builder: filmic tone mapping, soft studio reflections,
    // ambient occlusion in the creases (on capable devices) and a contact shadow under the feet,
    // with tissue shading on every system (lib/render-materials.js).
    // A studio sweep, not a landscape: the floor melts into the backdrop a few metres away.
    // Drawn only when something changes, and without ambient occlusion while the view moves
    // (the one frame after it settles is drawn in full), so an idle body costs nothing.
    let bg = 'black';
    try { if (localStorage.getItem(BG_KEY) === 'white') bg = 'white'; } catch { /* storage unavailable */ }
    const viewer = new Viewer3D(mount, {
      realism: true, environment: 'studio', dark: true, backdrop: `studio-${bg}`, ground: true, grid: false,
      fov: 40, fog: { near: 2.4, far: 9 }, renderOnDemand: true, adaptiveQuality: true,
    });
    viewer.fitEnvironment(new THREE.Box3(new THREE.Vector3(-0.45, 0, -0.3), new THREE.Vector3(0.45, 1.8, 0.3)));
    this._viewer = viewer;

    const dracoLoader = new DRACOLoader().setDecoderPath(DRACO);
    const gltfLoader  = new GLTFLoader().setDRACOLoader(dracoLoader);
    this._draco = dracoLoader;

    const root = new THREE.Group();
    viewer.scene.add(root);

    const HOME = { target: [0, 0.85, 0], position: [1.30, 1.50, 2.40] };
    viewer.controls.target.set(...HOME.target);
    viewer.camera.position.set(...HOME.position);
    viewer.controls.minDistance = 0.12;
    viewer.controls.maxDistance = 8;
    viewer.controls.update();

    const loaded  = new Map();   // system key → THREE.Group
    const visible = Object.fromEntries(systemKeys.map(k => [k, false]));
    const hidden  = new Set();   // structure ids hidden by the user
    let opacity = 1;
    let isolate = false;
    let selectedRegion = 'all';
    // Focus mode (opened from a link elsewhere in Toolbox): only these structures,
    // with a few neighbours drawn faint for orientation.
    let focus = null;             // { ids:Set, context:Set, marker, label }
    const contextMat = {};        // key → faint material for context structures
    let markerObj = null;
    this._loaded = loaded;

    /* ── hover / selection highlight ─────────────────────────────── */
    // Materials are shared per system, so the viewer's default highlight
    // (editing the material's emissive) would light up the whole system.
    // Swap the structure's meshes to the system's hover/selected material.
    viewer.setEmphasisHandler((obj, { hovered, selected }) => {
      const key = obj.userData.structure?.system;
      if (!systemMats[key]) return;
      const faint = focus?.context.has(obj.userData.structure?.id) && !selected && !hovered;
      const mat = selected ? highlightMat[key] : hovered ? hoverMat[key] : faint ? contextMat[key] : systemMats[key];
      obj.traverse(n => { if (n.isMesh) n.material = mat; });
    });

    /* ── loading ─────────────────────────────────────────────────── */

    const progressEl   = container.querySelector('#an-progress');
    const progressText = container.querySelector('#an-progress-text');
    const showProgress = msg => { progressEl.hidden = false; progressText.textContent = msg; };
    const hideProgress = ()  => { progressEl.hidden = true; };

    // One colour per structure, stored on its vertices (8 bits per channel), so a whole system still
    // draws with one shared material. Normals are smoothed where the mesh arrived without them.
    function paintGeometry(geo, colour) {
      if (!geo?.attributes?.position) return;
      if (!geo.attributes.normal) geo.computeVertexNormals();
      const n = geo.attributes.position.count;
      const c = new Uint8Array(n * 3);
      const r = Math.round(Math.min(1, colour.r) * 255), g = Math.round(Math.min(1, colour.g) * 255), b = Math.round(Math.min(1, colour.b) * 255);
      for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = g; c[i + 2] = b; }
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3, true));
    }

    async function loadSystem(key) {
      if (loaded.has(key)) return loaded.get(key);
      const meta = index.systems[key];
      showProgress(`Loading ${meta.label.toLowerCase()} — ${kb(meta.bytes)}…`);

      // Create shared materials for this system once
      if (!systemMats[key]) {
        const look = tissueLook(key);
        // White base: each structure carries its tissue colour as vertex colours (see tintStructure).
        const make = () => withTissueShading(new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: look.roughness,
          metalness: look.metalness,
          side: THREE.DoubleSide,
        }), look.shading);
        systemMats[key] = make();
        hoverMat[key] = make();
        hoverMat[key].emissive = new THREE.Color(0x404040);
        highlightMat[key] = make();
        highlightMat[key].emissive = new THREE.Color(0x0ea5e9);
        contextMat[key] = make();
        contextMat[key].transparent = true;
        contextMat[key].opacity = 0.16;
        contextMat[key].depthWrite = false;
        for (const m of [systemMats[key], hoverMat[key], highlightMat[key]]) {
          m.clippingPlanes = viewer.clipPlanes?.length ? viewer.clipPlanes : null;
          setOpacity(m);
        }
      }

      const gltf = await new Promise((resolve, reject) => {
        gltfLoader.load(
          `${BASE}${meta.file}`,
          resolve,
          evt => {
            if (evt.total) showProgress(`Loading ${meta.label.toLowerCase()} — ${Math.round(evt.loaded / evt.total * 100)}%`);
          },
          reject,
        );
      });

      const group = gltf.scene;
      group.name = `system:${key}`;
      const sharedMat = systemMats[key];
      // The index lists sRGB colours (the legend swatches use them as-is).
      const base = new THREE.Color().setRGB(...meta.color, THREE.SRGBColorSpace);
      for (const child of group.children) {
        child.userData.structure = byId.get(child.name) || { id: child.name, name: child.name, system: key };
        const s = child.userData.structure;
        const hex = tintFor(s);
        const colour = (hex == null ? base.clone() : new THREE.Color(hex)).multiplyScalar(shadeFor(s));
        child.traverse(n => {
          if (!n.isMesh) return;
          n.castShadow    = false;
          n.receiveShadow = false;
          paintGeometry(n.geometry, colour);
          // Use shared material — no clone(), which is the key perf win.
          n.material = sharedMat;
        });
        viewer.registerPickable(child);
      }
      // Its shaders compile before it appears (in parallel where the browser allows), not on the first frame.
      await viewer.prepare(group);
      root.add(group);
      loaded.set(key, group);
      viewer.invalidate();
      hideProgress();
      return group;
    }

    /* ── appearance ──────────────────────────────────────────────── */

    let appliedOpacity = 1;

    function setOpacity(m) {
      m.transparent = opacity < 1;
      m.depthWrite  = opacity > 0.85;
      m.opacity     = opacity;
      m.needsUpdate = true;
    }

    function applyAppearance() {
      const selId = viewer.selected?.userData.structure?.id ?? null;

      if (appliedOpacity !== opacity) {
        appliedOpacity = opacity;
        for (const m of allMats()) setOpacity(m);
      }

      for (const [key, group] of loaded) {
        group.visible = visible[key];
        if (!visible[key]) continue;
        for (const child of group.children) {
          const id = child.userData.structure?.id;
          if (focus) {
            const inFocus = focus.ids.has(id), inContext = focus.context.has(id);
            child.visible = inFocus || inContext;
            if (child.visible && child !== viewer.selected) {
              const mat = inContext ? contextMat[key] : systemMats[key];
              child.traverse(n => { if (n.isMesh) n.material = mat; });
            }
            continue;
          }
          child.visible = !hidden.has(id) && (!isolate || !selId || id === selId);
          if (child !== viewer.selected) child.traverse(n => { if (n.isMesh && n.material === contextMat[key]) n.material = systemMats[key]; });
        }
      }
      viewer.invalidate();
    }

    /* ── system toggles ──────────────────────────────────────────── */

    const systemsEl = container.querySelector('#an-systems');
    systemsEl.innerHTML = systemKeys.map(k => {
      const s = index.systems[k];
      return `<label class="t3d-toggle">
        <input type="checkbox" data-system="${k}">
        <span class="t3d-dot" style="background:${hex(s.color)}"></span>
        <span class="t3d-toggle-name">${s.label}</span>
        <span class="t3d-count">${s.count} · ${kb(s.bytes)}</span>
      </label>`;
    }).join('');

    systemsEl.addEventListener('change', async e => {
      const key = e.target.dataset.system;
      if (!key) return;
      const on = e.target.checked;
      e.target.disabled = true;
      try {
        if (on) await loadSystem(key);
        if (!this._alive) return;
        visible[key] = on;
        if (!on && viewer.selected?.userData.structure?.system === key) viewer.select(null);
        applyAppearance();
        renderList();
        // Frame the system just switched on. Framing the whole body left small
        // systems (the nervous system is only the brain) as a speck off-centre.
        if (on) viewer.frame(loaded.get(key), 1.15);
      } catch (err) {
        e.target.checked = false;
        showProgress(`Could not load ${key}: ${err.message}`);
        setTimeout(hideProgress, 4000);
      } finally {
        e.target.disabled = false;
      }
    });

    /* ── display controls ────────────────────────────────────────── */

    const opacityEl = container.querySelector('#an-opacity');
    opacityEl.addEventListener('input', () => {
      opacity = Number(opacityEl.value) / 100;
      container.querySelector('#an-opacity-out').textContent = `${opacityEl.value}%`;
      applyAppearance();
    });

    container.querySelector('#an-isolate').addEventListener('change', e => {
      isolate = e.target.checked;
      applyAppearance();
    });

    container.querySelector('#an-hide').addEventListener('click', () => {
      const id = viewer.selected?.userData.structure?.id;
      if (!id) return;
      hidden.add(id);
      viewer.select(null);
      applyAppearance();
      renderList();
    });

    /* ── cross-section ───────────────────────────────────────────── */

    const RANGE  = { x: [-0.5, 0.5], y: [0, 1.9], z: [-0.4, 0.4] };
    let planeAxis = null;
    const planeRow  = container.querySelector('#an-plane-row');
    const flipRow   = container.querySelector('#an-flip-row');
    const planePos  = container.querySelector('#an-plane-pos');
    const flipInput = container.querySelector('#an-flip');

    const applyPlane = () => {
      if (!planeAxis) viewer.setClipPlane(null);
      else {
        const [lo, hi] = RANGE[planeAxis];
        viewer.setClipPlane(planeAxis, lo + (hi - lo) * (Number(planePos.value) / 100), flipInput.checked);
      }
      // The viewer only clips materials currently on a mesh; the hover and
      // selected variants are swapped in later, so clip them too.
      for (const m of allMats()) { m.clippingPlanes = viewer.clipPlanes; m.needsUpdate = true; }
      viewer.invalidate();
    };

    container.querySelector('#an-plane').addEventListener('click', e => {
      const btn = e.target.closest('[data-plane]');
      if (!btn) return;
      for (const b of container.querySelectorAll('#an-plane .btn')) b.classList.toggle('is-active', b === btn);
      planeAxis = btn.dataset.plane === 'none' ? null : btn.dataset.plane;
      planeRow.hidden = flipRow.hidden = !planeAxis;
      applyPlane();
    });
    planePos.addEventListener('input', () => {
      container.querySelector('#an-plane-out').textContent = `${planePos.value}%`;
      applyPlane();
    });
    flipInput.addEventListener('change', applyPlane);

    /* ── search index + virtual list ─────────────────────────────── */

    // Pre-build search index once (O(n) single pass at startup).
    const searchIndex = buildSearchIndex(index.structures);

    const ITEM_HEIGHT = 34; // px — must match CSS .t3d-list-item height
    const listEl   = container.querySelector('#an-list');
    const filterEl = container.querySelector('#an-filter');
    const countEl  = container.querySelector('#an-count');

    // Render a single row into a recycled node
    function renderRow(node, s) {
      const isOff = !visible[s.system];
      const isHid = hidden.has(s.id);
      const isSel = viewer.selected?.userData.structure?.id === s.id;
      node.innerHTML = `<button class="t3d-list-item${isSel ? ' is-selected' : ''}${isOff ? ' is-off' : ''}"
              data-id="${s.id}" data-system="${s.system}" data-name="${s.name}" title="${s.name}">
        <span class="t3d-dot" style="background:${hex(index.systems[s.system].color)}"></span>
        <span class="an-item-name">${s.name}</span>
        ${isHid ? '<span class="an-item-tag">hidden</span>' : ''}
      </button>`;
    }

    const scroller = new VirtualScroller(listEl, ITEM_HEIGHT, renderRow);

    let filterTimeout;
    function renderList() {
      const q     = filterEl.value.trim().toLowerCase();
      const qStem = stemWord(q);

      const rows = searchIndex.filter(s => {
        if (q) {
          const hit = s._idx.includes(q) || (qStem && s._idx.includes(qStem));
          if (!hit) return false;
        }
        if (selectedRegion !== 'all' && s._region !== selectedRegion) return false;
        return true;
      });

      countEl.textContent = `${rows.length}`;
      scroller.setItems(rows);
    }

    /* ── pill region filter ──────────────────────────────────────── */

    container.querySelector('#an-region-pills').addEventListener('click', e => {
      const btn = e.target.closest('.an-pill');
      if (!btn) return;
      for (const b of container.querySelectorAll('.an-pill')) b.classList.remove('is-active');
      btn.classList.add('is-active');
      selectedRegion = btn.dataset.region;
      renderList();
    });

    /* ── list click (delegated) ──────────────────────────────────── */

    listEl.addEventListener('click', async e => {
      const btn = e.target.closest('[data-id]');
      if (!btn) return;
      const { id, system } = btn.dataset;

      if (!visible[system]) {
        const cb = systemsEl.querySelector(`[data-system="${system}"]`);
        cb.checked = true;
        cb.dispatchEvent(new Event('change', { bubbles: true }));
        for (let i = 0; i < 200 && !loaded.has(system); i++) await new Promise(r => setTimeout(r, 50));
      }
      hidden.delete(id);
      const obj = loaded.get(system)?.children.find(c => c.userData.structure?.id === id);
      if (obj) {
        applyAppearance();
        viewer.select(obj);
        focusOn(obj);
      }
    });

    filterEl.addEventListener('input', () => {
      clearTimeout(filterTimeout);
      filterTimeout = setTimeout(renderList, 120);
    });

    /* ── info panel ──────────────────────────────────────────────── */

    const infoEl = container.querySelector('#an-info');

    function focusOn(obj) {
      const box = new THREE.Box3().setFromObject(obj);
      if (box.isEmpty()) return;
      const centre = box.getCenter(new THREE.Vector3());
      const size   = box.getSize(new THREE.Vector3()).length();
      const dir    = viewer.camera.position.clone().sub(viewer.controls.target).normalize();
      viewer.controls.target.copy(centre);
      viewer.camera.position.copy(centre).add(dir.multiplyScalar(Math.max(size * 2.2, 0.2)));
      viewer.controls.update();
    }

    viewer.onSelect(obj => {
      const badgeEl = container.querySelector('#an-render-badge');
      const s = obj?.userData.structure;
      if (!s) {
        if (badgeEl) badgeEl.style.display = 'none';
        infoEl.innerHTML = `<div class="t3d-info-empty">
          <strong>Click any anatomical structure in 3D to explore</strong>
          <span>${VIEW_HINT}</span></div>`;
      } else {
        const detail = anatomyService.getDetail(s.name, s.system);
        const region = regionLabel(s.region || detail.region);
        const sys    = index.systems[s.system] || { label: s.system, color: [0.5, 0.5, 0.5] };
        const fmaUrl = (s.fma || detail.fma)
          ? `https://bioportal.bioontology.org/ontologies/FMA?p=classes&conceptid=http%3A%2F%2Fpurl.org%2Fsig%2Font%2Ffma%2Ffma${s.fma || detail.fma}`
          : null;

        // HUD badge
        if (badgeEl) {
          badgeEl.style.display = 'flex';
          badgeEl.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; width:100%;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span class="t3d-dot" style="background:${hex(sys.color)}; width:8px; height:8px; border-radius:50%; display:inline-block;"></span>
                <span style="font-size:0.75rem; font-weight:700; color:var(--text);">${sys.label}</span>
                <span style="font-size:0.68rem; padding:1px 6px; border-radius:var(--radius-control-sm); background:var(--bg-subtle); color:var(--text-secondary); border:1px solid var(--border); font-family:var(--mono);">${region}</span>
              </div>
              <button type="button" class="btn btn-secondary btn-circle" id="an-badge-close" title="Close" aria-label="Close" style="--circle-size:22px; flex-shrink:0; font-size:12px; line-height:1;">&times;</button>
            </div>
            <h4 style="margin:6px 0 2px; font-size:0.96rem; font-weight:700; color:var(--text); line-height:1.2;">${s.name}</h4>
            ${detail.commonName && detail.commonName.toLowerCase() !== s.name.toLowerCase() ? `<div style="font-size:0.76rem; color:var(--text-secondary); margin-bottom:4px;">Common: ${detail.commonName}</div>` : ''}
            <p style="margin:2px 0 6px; font-size:0.78rem; line-height:1.4; color:var(--text-secondary); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${detail.functionDesc || detail.clinicalNotes || 'Anatomical structure'}</p>
            <div style="display:flex; justify-content:flex-end; align-items:center; width:100%; border-top:1px solid var(--border); padding-top:6px; margin-top:4px;">
              <button type="button" id="an-badge-show-more" class="btn btn-primary btn-sm" style="font-size:0.72rem; padding:3px 10px; border-radius:var(--radius-control);">
                Show more details &darr;
              </button>
            </div>
          `;
          badgeEl.querySelector('#an-badge-close')?.addEventListener('click', e => {
            e.stopPropagation();
            badgeEl.style.display = 'none';
          });
          badgeEl.querySelector('#an-badge-show-more')?.addEventListener('click', e => {
            e.stopPropagation();
            infoEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }

        infoEl.innerHTML = `
          <div class="t3d-info-head" style="align-items:flex-start; margin-bottom:10px;">
            <div style="flex:1;">
              <div style="display:flex; align-items:center; gap:6px; margin-bottom:3px; flex-wrap:wrap;">
                <span class="t3d-dot" style="background:${hex(sys.color)}"></span>
                <span class="t3d-info-system" style="margin:0;">${sys.label}</span>
                <span style="font-size:0.72rem; padding:1px 6px; border-radius:var(--radius-control-sm); background:var(--g150); color:var(--g700);">${region}</span>
                ${fmaUrl ? `<a class="an-fma" href="${fmaUrl}" target="_blank" rel="noopener" style="font-size:0.72rem;">FMA ${s.fma || detail.fma}</a>` : ''}
              </div>
              <h3 style="margin:0; font-size:1.15rem; color:var(--black);">${s.name}</h3>
              ${detail.commonName && detail.commonName.toLowerCase() !== s.name.toLowerCase() ? `<div style="font-size:0.8rem; color:var(--g600); margin-top:2px;">Common: ${detail.commonName}</div>` : ''}
            </div>
          </div>

          <!-- Function & Physiology -->
          <div style="margin-bottom:8px;">
            <span style="font-size:0.75rem; font-weight:700; text-transform:uppercase; color:var(--g600); letter-spacing:0.04em;">Function</span>
            <p style="margin:2px 0 0; font-size:0.82rem; line-height:1.45; color:var(--g800);">${detail.functionDesc}</p>
          </div>

          <!-- Clinical Pearls -->
          <div style="margin-bottom:8px; background:rgba(239,68,68,0.05); border-left:3px solid var(--danger); padding:6px 10px; border-radius:0 var(--radius-ui) var(--radius-ui) 0;">
            <span style="font-size:0.74rem; font-weight:700; text-transform:uppercase; color:var(--danger); letter-spacing:0.04em;">Clinical Pearls &amp; Pathology</span>
            <p style="margin:2px 0 0; font-size:0.8rem; line-height:1.4; color:#7f1d1d;">${detail.clinicalNotes}</p>
          </div>

          <!-- Neurovascular Details -->
          ${(detail.innervation || detail.bloodSupply) ? `
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px; font-size:0.78rem;">
              ${detail.innervation ? `
                <div style="background:var(--g100); padding:6px 8px; border-radius:var(--radius-ui);">
                  <b style="color:var(--g800);">Innervation:</b>
                  <div style="color:var(--g700); margin-top:2px;">${detail.innervation}</div>
                </div>` : ''}
              ${detail.bloodSupply ? `
                <div style="background:var(--g100); padding:6px 8px; border-radius:var(--radius-ui);">
                  <b style="color:var(--g800);">Blood Supply:</b>
                  <div style="color:var(--g700); margin-top:2px;">${detail.bloodSupply}</div>
                </div>` : ''}
            </div>` : ''}

          <!-- Articulations / Related Structures -->
          ${(detail.relations && detail.relations.length) ? `
            <div style="margin-top:6px;">
              <span style="font-size:0.74rem; font-weight:700; text-transform:uppercase; color:var(--g600);">Articulations / Related</span>
              <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px;">
                ${detail.relations.map(rel => `<span style="font-size:0.74rem; background:var(--white); border:1px solid var(--g200); padding:2px 6px; border-radius:var(--radius-ui); color:var(--g800);">${rel}</span>`).join('')}
              </div>
            </div>` : ''}
        `;
      }

      if (isolate) applyAppearance();
      scroller.markSelected(s?.id ?? null);
      if (s?.id) scroller.scrollToId(s.id);
    });

    /* ── toolbar ─────────────────────────────────────────────────── */

    container.querySelector('#an-views').addEventListener('click', e => {
      const btn = e.target.closest('[data-view]');
      if (!btn) return;
      for (const b of container.querySelectorAll('#an-views .btn')) b.classList.toggle('is-active', b === btn);
      const dirs = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0], top: [0, 1, 0.001], iso: [0.6, 0.25, 1] };
      const dist = viewer.camera.position.distanceTo(viewer.controls.target);
      viewer.camera.position.copy(viewer.controls.target)
        .add(new THREE.Vector3(...dirs[btn.dataset.view]).normalize().multiplyScalar(dist));
      viewer.controls.update();
    });

    container.querySelector('#an-spin').addEventListener('change', e => { viewer.controls.autoRotate = e.target.checked; viewer.invalidate(); });

    const bgEl = container.querySelector('#an-bg');
    const paintBg = () => {
      for (const b of bgEl.querySelectorAll('[data-bg]')) {
        const on = b.dataset.bg === bg;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      }
    };
    paintBg();
    bgEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-bg]');
      if (!btn || btn.dataset.bg === bg) return;
      bg = btn.dataset.bg;
      try { localStorage.setItem(BG_KEY, bg); } catch { /* storage unavailable */ }
      viewer.setBackdrop(`studio-${bg}`);
      paintBg();
    });

    // Any control in the tool may change what is drawn; with render-on-demand, redraw after it.
    for (const type of ['input', 'change', 'click']) container.addEventListener(type, () => viewer.invalidate(200), true);

    container.querySelector('#an-reset').addEventListener('click', () => {
      exitFocus();
      hidden.clear();
      isolate = false;
      container.querySelector('#an-isolate').checked = false;
      opacityEl.value = 100;
      opacity = 1;
      container.querySelector('#an-opacity-out').textContent = '100%';
      viewer.select(null);
      applyAppearance();
      renderList();
      viewer.controls.target.set(...HOME.target);
      viewer.camera.position.set(...HOME.position);
      viewer.controls.update();
      if (loaded.size) viewer.frame(root, 1.15);
    });

    /* ── start ───────────────────────────────────────────────────── */

    /* ── focus mode (links from the Vehicle Guide, the Assistant…) ── */

    const focusEl = container.querySelector('#an-focus');
    const byName = new Map(index.structures.map(s => [s.name.toLowerCase(), s]));
    const objectFor = id => { for (const g of loaded.values()) { const o = g.children.find(c => c.userData.structure?.id === id); if (o) return o; } return null; };

    /** A red band around part of a bone: from/to are fractions along its long axis. */
    function buildMarker(obj, from, to) {
      obj.updateWorldMatrix(true, true);
      const pts = [];
      const v = new THREE.Vector3();
      obj.traverse(n => {
        if (!n.isMesh) return;
        const pos = n.geometry.attributes.position;
        const step = Math.max(1, Math.floor(pos.count / 6000));
        for (let i = 0; i < pos.count; i += step) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld).clone());
      });
      if (!pts.length) return null;
      const box = new THREE.Box3().setFromPoints(pts);
      const size = box.getSize(new THREE.Vector3());
      const axis = size.y >= size.x && size.y >= size.z ? 'y' : size.x >= size.z ? 'x' : 'z';
      const others = ['x', 'y', 'z'].filter(a => a !== axis);
      // Measure from the upper end (y), or from the body's midline (x) for the clavicle.
      const lo = box.min[axis], hi = box.max[axis], len = hi - lo;
      const fromMidline = axis === 'x' && Math.abs(hi) > Math.abs(lo);
      const at = f => (axis === 'y' ? hi - f * len : fromMidline ? lo + f * len : hi - f * len);
      const a = Math.min(at(from), at(to)), b = Math.max(at(from), at(to));
      const slice = pts.filter(p => p[axis] >= a && p[axis] <= b);
      if (!slice.length) return null;
      const c = { [others[0]]: 0, [others[1]]: 0 };
      for (const p of slice) { c[others[0]] += p[others[0]]; c[others[1]] += p[others[1]]; }
      c[others[0]] /= slice.length; c[others[1]] /= slice.length;
      let r = 0;
      for (const p of slice) r = Math.max(r, Math.hypot(p[others[0]] - c[others[0]], p[others[1]] - c[others[1]]));
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.25, r * 1.25, b - a, 40, 1, true), mat);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const ring = (y) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r * 1.25, Math.max(r * 0.05, 0.0012), 8, 48), ringMat); m.rotation.x = Math.PI / 2; m.position.y = y; return m; };
      band.add(ring((b - a) / 2), ring(-(b - a) / 2));
      group.add(band);
      const mid = (a + b) / 2;
      group.position.set(axis === 'x' ? mid : c.x ?? 0, axis === 'y' ? mid : c.y ?? 0, axis === 'z' ? mid : c.z ?? 0);
      if (axis === 'x') group.rotation.z = Math.PI / 2;
      if (axis === 'z') group.rotation.x = Math.PI / 2;
      group.renderOrder = 10;
      return group;
    }

    function exitFocus() {
      if (!focus) return;
      focus = null;
      if (markerObj) { root.remove(markerObj); markerObj.traverse(n => { n.geometry?.dispose(); n.material?.dispose?.(); }); markerObj = null; }
      focusEl.hidden = true;
      applyAppearance();
      renderList();
    }

    const enterFocus = async (req) => {
      const want = (req.structures || []).map(n => byName.get(String(n).toLowerCase())).filter(Boolean);
      const ctx = (req.context || []).map(n => byName.get(String(n).toLowerCase())).filter(Boolean);
      if (!want.length) return false;
      const systems = [...new Set([...want, ...ctx].map(s => s.system))];
      for (const key of systems) {
        const cb = systemsEl.querySelector(`[data-system="${key}"]`);
        if (!cb) continue;
        await loadSystem(key);
        if (!this._alive) return false;
        visible[key] = true; cb.checked = true;
      }
      focus = { ids: new Set(want.map(s => s.id)), context: new Set(ctx.map(s => s.id)), label: req.label || want[0].name };
      applyAppearance();
      renderList();
      const box = new THREE.Box3();
      for (const s of want) { const o = objectFor(s.id); if (o) box.expandByObject(o); }
      if (req.marker) {
        const target = objectFor(byName.get(req.marker.structure.toLowerCase())?.id);
        if (target) { markerObj = buildMarker(target, req.marker.from, req.marker.to); if (markerObj) root.add(markerObj); }
      }
      if (!box.isEmpty()) {
        // Look from the front, slightly to the side, then fit the focused structures to the canvas.
        const centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
        viewer.controls.target.copy(centre);
        viewer.camera.position.copy(centre).add(new THREE.Vector3(0.35, 0.18, 1).normalize().multiplyScalar(Math.max(size * 1.7, 0.18)));
        viewer.controls.update();
        const marked = req.marker && objectFor(byName.get(req.marker.structure.toLowerCase())?.id);
        viewer.frame(marked || root, marked ? 1.15 : 1.1);
      }
      const first = objectFor((req.marker && byName.get(req.marker.structure.toLowerCase())?.id) || want[0].id);
      if (first) viewer.select(first);
      // On phones the floating badge would cover the part; its details are just below the viewer.
      if (matchMedia('(max-width: 640px)').matches) container.querySelector('#an-render-badge').style.display = 'none';
      focusEl.hidden = false;
      focusEl.innerHTML = `
        <div class="an-focus-text">
          <span class="an-focus-kicker">${req.from ? `From ${escapeText(req.from)}` : 'Focused view'}</span>
          <strong>${escapeText(req.title || focus.label)}</strong>
          ${req.marker ? '<span class="an-focus-note"><i></i> Red band: the region involved</span>' : ''}
        </div>
        <div class="an-focus-actions">
          <button type="button" class="btn btn-sm" data-focus="context">Surrounding anatomy</button>
          <button type="button" class="btn btn-sm" data-focus="exit">Whole body</button>
        </div>`;
      return true;
    };
    const escapeText = t => String(t ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

    focusEl.addEventListener('click', async e => {
      const act = e.target.closest('[data-focus]')?.dataset.focus;
      if (act === 'exit') { exitFocus(); viewer.frame(root, 1.15); }
      if (act === 'context' && focus) {
        // Everything in the regions of the focused structures, still faint around the focus.
        const regions = new Set([...focus.ids].map(id => byId.get(id)?.region).filter(Boolean));
        for (const s of index.structures) if (regions.has(s.region) && visible[s.system] && !focus.ids.has(s.id)) focus.context.add(s.id);
        applyAppearance();
        e.target.closest('[data-focus]').disabled = true;
      }
    });

    renderList();
    let focusRequest = null;
    try { focusRequest = JSON.parse(localStorage.getItem('toolbox.anatomy.focus') || 'null'); localStorage.removeItem('toolbox.anatomy.focus'); } catch { /* storage unavailable */ }
    if (!(focusRequest && await enterFocus(focusRequest))) {
      // Don't auto-load all systems — let the user select.
      // Auto-load skeletal only as the default starting point.
      const skeletalCb = systemsEl.querySelector('[data-system="skeletal"]');
      if (skeletalCb) {
        skeletalCb.checked = true;
        skeletalCb.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  },

  destroy() {
    this._alive = false;
    this._draco?.dispose();
    this._viewer?.dispose();
    this._viewer = null;
    this._loaded = null;
  },
};
