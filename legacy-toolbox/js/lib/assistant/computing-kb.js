/* ============================================================
   Semiconductors and computers for the Assistant.

   computingReference() answers in five ways:
   - topic:     reference notes (semiconductor physics, devices, how
                chips are made, process nodes, CPU and memory
                architecture, GPUs, storage, buses, number systems,
                operating systems, networking hardware);
   - material:  semiconductor properties (band gap, mobility, uses);
   - interface: bandwidths of PCIe, USB, Thunderbolt, DDR, HDMI,
                DisplayPort, Wi-Fi, Ethernet, SATA, NVMe;
   - latency:   the latency ladder from a register to a round trip
                across the world;
   - calc:      dynamic power, Ohm's law, resistor dividers, RC time
                constant, data transfer time, bandwidth of a memory
                bus, Amdahl's law, number base conversion, intrinsic
                carrier concentration ratio, diode current.
   Product details (prices, the newest chips) change monthly: the
   notes tell the model to check the web for anything current.
   ============================================================ */

const T = (id, title, match, points) => ({ id, title, match, points });

export const COMP_TOPICS = [
  T('semiconductors', 'Semiconductor physics', /\bsemiconductor|band ?gap|doping|n-type|p-type|electron|hole|silicon|germanium|carrier|fermi|intrinsic|extrinsic/i, [
    'A semiconductor has a band gap small enough (about 0.5–4 eV) for electrons to cross into the conduction band with heat, light or doping; metals have no gap, insulators have large ones (diamond 5.5 eV, SiO2 about 9 eV).',
    'Doping silicon with group V atoms (phosphorus, arsenic) adds electrons: n-type. Group III atoms (boron) add holes: p-type. Typical doping is 10¹⁵–10²⁰ atoms/cm³ against silicon’s 5 × 10²² atoms/cm³.',
    'Intrinsic carrier concentration in silicon is about 1 × 10¹⁰ /cm³ at 300 K; it roughly doubles every 8–11 °C, which is why chips leak more current when hot.',
    'Direct band-gap materials (GaAs, GaN, InP) emit light efficiently: LEDs and lasers. Silicon has an indirect gap: excellent for logic, poor at emitting light.',
    'Wide band-gap materials (SiC 3.26 eV, GaN 3.4 eV) switch high voltages efficiently: EV inverters, fast chargers, 5G power amplifiers.',
  ]),
  T('devices', 'Diodes and transistors', /\bdiode|transistor|mosfet|bjt|finfet|gaafet|gate[- ]all[- ]around|cmos|threshold voltage|pn junction|junction/i, [
    'A p-n junction conducts one way: forward voltage about 0.6–0.7 V for silicon, 0.2–0.3 V for Schottky, 1.8–3.3 V for LEDs depending on colour. Diode current I = Is (e^(V/(n·VT)) − 1), VT ≈ 25.9 mV at 300 K.',
    'A MOSFET is a voltage-controlled switch: gate voltage above the threshold (Vth) forms a channel between source and drain. CMOS pairs an n-MOSFET with a p-MOSFET so a logic gate draws current only while switching.',
    'Planar transistors gave way to FinFETs (Intel 22 nm in 2011, TSMC 16 nm) and now gate-all-around nanosheets (Samsung 3 nm, TSMC N2, Intel 20A/18A RibbonFET), each wrapping the gate further round the channel to stop leakage.',
    'BJTs (bipolar) amplify current (gain β often 50–300); they remain in analogue, RF and power circuits. IGBTs combine MOS input and bipolar output for high-power switching.',
  ]),
  T('fabrication', 'How chips are made', /\bfab|fabricat|lithograph|euv|duv|wafer|photoresist|etch|deposition|foundry|tsmc|asml|cleanroom|yield|die\b|packaging|chiplet/i, [
    'Sand to silicon: quartz is reduced to metallurgical silicon, purified to 99.9999999% (nine nines), grown into a single-crystal ingot (Czochralski) and sliced into 300 mm wafers.',
    'The front end repeats: deposit a layer, coat with photoresist, expose a pattern through a mask, develop, etch or implant, strip, clean, inspect; a modern chip needs hundreds to over a thousand steps and 60–100 masks.',
    'Lithography sets the smallest features: DUV uses 193 nm ArF light (with immersion and multiple patterning), EUV uses 13.5 nm light from tin plasma; only ASML builds EUV scanners (High-NA EUV, 0.55 NA, for the 2 nm era and below).',
    'The back end of line builds 10–20 copper interconnect layers; then wafers are tested, diced, packaged and tested again. Advanced packaging (CoWoS, Foveros, 3D stacking, chiplets with UCIe) now matters as much as transistors.',
    'Yield falls with die area and defect density: Y ≈ e^(−A·D0). This is why big chips are split into chiplets.',
    'The industry: design houses (Apple, NVIDIA, AMD, Qualcomm), foundries (TSMC, Samsung, Intel Foundry, GlobalFoundries, SMIC), equipment (ASML, Applied Materials, Lam, Tokyo Electron, KLA), EDA software (Synopsys, Cadence, Siemens), IP (Arm).',
  ]),
  T('nodes', 'Process nodes', /\bnode|nm\b|nanometer|nanometre|3 ?nm|2 ?nm|5 ?nm|7 ?nm|moore.s law|transistor density|n3|n2|18a/i, [
    'Node names (7 nm, 5 nm, 3 nm) are marketing labels, no longer a physical gate length; compare transistor density (millions per mm²) and performance-per-watt instead.',
    'Approximate timeline: TSMC N7 (2018), N5 (2020, Apple A14), N3 (2022–23, Apple A17 Pro/M3), N2 with nanosheets (volume production 2025–26); Intel 7, Intel 4, Intel 3, then 20A/18A with RibbonFET and backside power (PowerVia); Samsung 3 nm GAA from 2022.',
    'Moore’s law (transistor counts doubling about every two years) has slowed in cost terms: each new node is far more expensive per wafer, so gains now also come from packaging, specialised accelerators and software.',
  ]),
  T('cpu', 'CPU architecture', /\bcpu|processor|core|pipeline|cache|branch predict|out[- ]of[- ]order|superscalar|clock|ghz|ipc|x86|arm\b|risc[- ]?v|instruction set|isa/i, [
    'Performance ≈ instructions per clock (IPC) × clock frequency × cores used. Frequencies have plateaued around 3–6 GHz since about 2005 (power wall), so gains come from IPC, more cores and specialised units.',
    'A modern core fetches, decodes and issues several instructions per cycle (superscalar), executes them out of order, predicts branches (> 95% accuracy) and speculates; a mispredicted branch costs about 15–20 cycles.',
    'Caches: L1 32–64 KB per core (about 1 ns), L2 0.5–3 MB (about 3–5 ns), L3 tens of MB shared (about 10–20 ns); main memory about 60–100 ns.',
    'ISAs: x86-64 (Intel, AMD; CISC with micro-op translation), Arm (AArch64: phones, Apple M-series, servers like Graviton), RISC-V (open, royalty-free, growing in microcontrollers and accelerators).',
    'Heterogeneous designs mix big performance cores with small efficiency cores (Arm big.LITTLE, Intel P/E-cores, Apple P/E-cores).',
  ]),
  T('memory', 'Memory and storage', /\bram|dram|sram|ddr|lpddr|hbm|memory|storage|ssd|nvme|hdd|flash|nand|cache|virtual memory/i, [
    'SRAM (6 transistors per bit, fast, used for caches) versus DRAM (1 transistor and 1 capacitor, dense, needs refresh every 64 ms, used for main memory).',
    'DDR5 runs at about 4800–8000 MT/s; each 64-bit channel moves MT/s × 8 bytes (DDR5-6400: 51.2 GB/s). HBM stacks DRAM next to GPUs for over 1 TB/s per stack (HBM3E).',
    'NAND flash stores charge in cells holding 1 (SLC), 2 (MLC), 3 (TLC) or 4 (QLC) bits; more bits mean cheaper but slower and less durable. SSDs spread writes (wear levelling).',
    'NVMe SSDs on PCIe 4.0 ×4 reach about 7 GB/s, PCIe 5.0 about 14 GB/s; SATA SSDs cap near 550 MB/s; hard disks 150–280 MB/s with about 4–10 ms seeks.',
  ]),
  T('gpu', 'GPUs and AI accelerators', /\bgpu|graphics card|cuda|shader|tensor core|npu|tpu|accelerator|vram|ai chip|flops/i, [
    'A GPU runs thousands of simple threads in lockstep groups (warps of 32 on NVIDIA, wavefronts of 32/64 on AMD): ideal for graphics and matrix maths, poor at branchy serial code.',
    'AI throughput is quoted in FLOPS at a precision (FP32, FP16/BF16, FP8, INT8); training is usually limited by memory bandwidth and interconnect (NVLink, InfiniBand) as much as compute.',
    'NPUs in phones and laptops run small models efficiently (tens of TOPS); data-centre accelerators include NVIDIA H100/H200/B200, AMD MI300 series, Google TPUs and AWS Trainium.',
  ]),
  T('digital', 'Digital logic and number systems', /\bbinary|hexadecimal|hex\b|octal|two.s complement|logic gate|boolean|flip[- ]?flop|adder|bit\b|byte|floating point|ieee 754/i, [
    'Bits and bytes: 1 byte = 8 bits; KB/MB/GB in storage marketing are powers of 10, while KiB/MiB/GiB are powers of 2 (a "1 TB" drive shows as about 931 GiB).',
    'Two’s complement represents negative integers: invert the bits and add 1; an n-bit signed integer spans −2^(n−1) to 2^(n−1) − 1.',
    'IEEE 754 doubles have 52 fraction bits (about 15–17 significant decimal digits), which is why 0.1 + 0.2 ≠ 0.3 exactly.',
    'NAND and NOR are universal gates; a full adder takes A, B and carry-in; flip-flops store one bit and clock the whole of synchronous logic.',
  ]),
  T('buses', 'Buses and interfaces', /\bpcie|usb|thunderbolt|hdmi|displayport|sata|ethernet|wi-?fi|bluetooth|bandwidth|lane|interface|port/i, [
    'Use computing_reference mode "interface" for exact bandwidths. Rules of thumb: each PCIe generation doubles per-lane speed; USB names are confusing, so quote the Gbps; Thunderbolt 4 and USB4 share 40 Gbps (USB4 v2 and Thunderbolt 5 reach 80–120 Gbps).',
    'Real-world throughput is lower than the line rate: encoding (8b/10b loses 20%, 128b/130b about 1.5%) and protocol overhead.',
  ]),
  T('os', 'Operating systems and how software runs', /\boperating system|kernel|process|thread|scheduler|interrupt|syscall|virtualization|hypervisor|boot|bios|uefi|driver/i, [
    'The kernel manages processes (isolated address spaces), threads (share memory), scheduling, memory (virtual memory with page tables and the TLB), files and devices (drivers).',
    'Boot: firmware (UEFI) initialises hardware, finds the bootloader, which loads the kernel; the kernel starts the first user process (init/systemd, launchd, wininit).',
    'Hypervisors run virtual machines (type 1 on bare metal: ESXi, Hyper-V, KVM; type 2 on an OS: VirtualBox); containers share the host kernel and are much lighter.',
  ]),
  T('electronics', 'Circuits and electronics', /\bcircuit|resistor|capacitor|inductor|ohm|voltage|current|power supply|pcb|arduino|raspberry|microcontroller|esp32|soldering/i, [
    'Ohm’s law V = I R; power P = V I = I² R. Capacitors store charge (Q = C V), resist voltage change; inductors resist current change.',
    'RC time constant τ = R C: a capacitor charges to 63% in one τ and is essentially full after 5 τ.',
    'Microcontrollers (Arduino/AVR, ESP32, RP2040, STM32) run one program on bare metal with GPIO, ADC, PWM, I2C, SPI and UART; single-board computers (Raspberry Pi) run a full OS.',
    'Logic levels: 3.3 V devices can be damaged by 5 V signals; use level shifters or dividers.',
  ]),
];

/* ---------------- data ---------------- */

export const MATERIALS = {
  silicon: { name: 'Silicon (Si)', bandgap_eV: 1.12, type: 'indirect', electron_mobility: 1400, hole_mobility: 450, uses: 'Almost all logic, memory, solar cells' },
  germanium: { name: 'Germanium (Ge)', bandgap_eV: 0.66, type: 'indirect', electron_mobility: 3900, hole_mobility: 1900, uses: 'Early transistors, infrared optics, SiGe strained channels' },
  gaas: { name: 'Gallium arsenide (GaAs)', bandgap_eV: 1.42, type: 'direct', electron_mobility: 8500, hole_mobility: 400, uses: 'RF amplifiers, lasers, high-efficiency solar cells' },
  gan: { name: 'Gallium nitride (GaN)', bandgap_eV: 3.4, type: 'direct', electron_mobility: 1500, hole_mobility: 30, uses: 'Blue and white LEDs, fast chargers, RF power, 5G' },
  sic: { name: 'Silicon carbide (4H-SiC)', bandgap_eV: 3.26, type: 'indirect', electron_mobility: 900, hole_mobility: 120, uses: 'EV inverters, high-voltage power switching' },
  inp: { name: 'Indium phosphide (InP)', bandgap_eV: 1.34, type: 'direct', electron_mobility: 5400, hole_mobility: 200, uses: 'Fibre-optic lasers and detectors, very high frequency electronics' },
  diamond: { name: 'Diamond', bandgap_eV: 5.47, type: 'indirect', electron_mobility: 2200, hole_mobility: 1800, uses: 'Heat spreaders; research power devices' },
  ga2o3: { name: 'Gallium oxide (β-Ga2O3)', bandgap_eV: 4.8, type: 'direct-ish', electron_mobility: 200, hole_mobility: null, uses: 'Emerging ultra-wide band-gap power devices' },
};

export const INTERFACES = {
  'PCIe 3.0': 'about 1 GB/s per lane each way (8 GT/s, 128b/130b); ×16 ≈ 15.8 GB/s',
  'PCIe 4.0': 'about 2 GB/s per lane (16 GT/s); ×4 ≈ 7.9 GB/s, ×16 ≈ 31.5 GB/s',
  'PCIe 5.0': 'about 3.9 GB/s per lane (32 GT/s); ×4 ≈ 15.8 GB/s, ×16 ≈ 63 GB/s',
  'PCIe 6.0': 'about 7.6 GB/s per lane (64 GT/s, PAM4, FLIT); ×16 ≈ 121 GB/s',
  'USB 2.0': '480 Mbps',
  'USB 3.2 Gen 1 (USB 3.0, "5Gbps")': '5 Gbps',
  'USB 3.2 Gen 2 ("10Gbps")': '10 Gbps',
  'USB 3.2 Gen 2x2 ("20Gbps")': '20 Gbps',
  'USB4 / Thunderbolt 4': '40 Gbps (Thunderbolt 4 guarantees 32 Gbps PCIe and two 4K displays)',
  'USB4 v2 / Thunderbolt 5': '80 Gbps symmetric, up to 120 Gbps in one direction for displays',
  'SATA III': '6 Gbps line rate, about 550–600 MB/s usable',
  'NVMe (PCIe 4.0 ×4)': 'up to about 7.5 GB/s sequential',
  'NVMe (PCIe 5.0 ×4)': 'up to about 14 GB/s sequential',
  'DDR4-3200': '25.6 GB/s per 64-bit channel',
  'DDR5-4800': '38.4 GB/s per channel (two 32-bit subchannels)',
  'DDR5-6400': '51.2 GB/s per channel',
  'LPDDR5X-8533': 'about 68 GB/s per 64-bit interface',
  'HBM3': 'about 819 GB/s per stack',
  'HBM3E': 'about 1.2 TB/s per stack',
  'HDMI 2.0': '18 Gbps (4K60)',
  'HDMI 2.1': '48 Gbps (4K120, 8K60)',
  'DisplayPort 1.4': '32.4 Gbps (25.9 Gbps data)',
  'DisplayPort 2.1': 'up to 80 Gbps (UHBR20)',
  'Ethernet': '1 GbE ≈ 118 MB/s usable; 2.5 GbE; 10 GbE ≈ 1.1 GB/s; data centres 100–800 GbE',
  'Wi-Fi 5 (802.11ac)': 'up to 3.5 Gbps theoretical; typically 300–800 Mbps real',
  'Wi-Fi 6/6E (802.11ax)': 'up to 9.6 Gbps theoretical; 6E adds the 6 GHz band',
  'Wi-Fi 7 (802.11be)': 'up to 46 Gbps theoretical; 320 MHz channels, multi-link operation',
  'Bluetooth 5.x': '2 Mbps LE PHY; LE Audio with LC3',
};

export const LATENCY = [
  ['CPU register / 1 cycle at 4 GHz', '0.25 ns'],
  ['L1 cache hit', '~1 ns'],
  ['Branch mispredict', '~4–5 ns'],
  ['L2 cache hit', '~3–5 ns'],
  ['L3 cache hit', '~10–20 ns'],
  ['Main memory (DRAM)', '~60–100 ns'],
  ['Compress 1 KB (fast codec)', '~2 µs'],
  ['Read 4 KB from NVMe SSD', '~10–100 µs'],
  ['Round trip in the same data centre', '~0.5 ms'],
  ['Read 1 MB sequentially from SSD', '~0.1–0.3 ms'],
  ['Hard disk seek', '~4–10 ms'],
  ['Round trip Lagos ↔ London', '~90–130 ms'],
  ['Round trip California ↔ Netherlands', '~150 ms'],
];

/* ---------------- calculators ---------------- */

const r = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const SI = (x, unit) => { const a = Math.abs(x); const [f, s] = a >= 1e9 ? [1e9, 'G'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : a >= 1 ? [1, ''] : a >= 1e-3 ? [1e-3, 'm'] : a >= 1e-6 ? [1e-6, 'µ'] : a >= 1e-9 ? [1e-9, 'n'] : [1e-12, 'p']; return `${r(x / f, 3)} ${s}${unit}`; };

export function compCalc(name, p = {}) {
  const n = (k) => (p[k] === undefined || p[k] === '' ? NaN : Number(p[k]));
  switch (String(name).toLowerCase()) {
    case 'dynamic_power': { const a = n('activity') || 0.1, C = n('capacitance_f'), V = n('voltage'), f = n('frequency_hz'); if (!(C > 0 && V > 0 && f > 0)) throw new Error('Give capacitance_f, voltage, frequency_hz (activity optional, default 0.1).'); const P = a * C * V * V * f; return { power_w: r(P, 6), readable: SI(P, 'W'), formula: 'P = α C V² f', note: 'Power scales with the square of voltage: that is why lowering voltage saves the most.' }; }
    case 'ohm': { const V = n('voltage'), I = n('current'), R = n('resistance'); if ([V, I, R].filter(x => !Number.isNaN(x)).length < 2) throw new Error('Give two of voltage, current and resistance.'); if (Number.isNaN(V)) return { voltage: r(I * R, 6), power_w: r(I * I * R, 6) }; if (Number.isNaN(I)) return { current: r(V / R, 6), power_w: r(V * V / R, 6) }; return { resistance: r(V / I, 6), power_w: r(V * I, 6) }; }
    case 'divider': { const vin = n('vin'), r1 = n('r1'), r2 = n('r2'); if (!(vin > 0 && r1 > 0 && r2 > 0)) throw new Error('Give vin, r1 (top) and r2 (bottom).'); return { vout: r(vin * r2 / (r1 + r2), 4), formula: 'Vout = Vin × R2 / (R1 + R2)', current_a: r(vin / (r1 + r2), 6) }; }
    case 'rc': { const R = n('resistance'), C = n('capacitance_f'); if (!(R > 0 && C > 0)) throw new Error('Give resistance (Ω) and capacitance_f.'); const tau = R * C; return { tau_s: tau, readable: SI(tau, 's'), cutoff_hz: r(1 / (2 * Math.PI * tau), 3), note: '63% charged after τ, 99% after 5τ; the RC low-pass cut-off is 1/(2πRC).' }; }
    case 'transfer_time': { const size = n('size_gb'), rate = n('rate_mb_s'); if (!(size > 0 && rate > 0)) throw new Error('Give size_gb and rate_mb_s.'); const s = size * 1000 / rate; return { seconds: r(s, 1), readable: s > 3600 ? `${r(s / 3600, 2)} h` : s > 60 ? `${r(s / 60, 1)} min` : `${r(s, 1)} s` }; }
    case 'memory_bandwidth': { const mts = n('mt_s'), bits = n('bus_bits') || 64, ch = n('channels') || 1; if (!(mts > 0)) throw new Error('Give mt_s (e.g. 6400), bus_bits (64) and channels.'); const gbs = mts * 1e6 * bits / 8 * ch / 1e9; return { gb_s: r(gbs, 2), formula: 'MT/s × bus width (bytes) × channels' }; }
    case 'amdahl': { const pfrac = n('parallel_fraction'), cores = n('cores'); if (!(pfrac >= 0 && pfrac <= 1 && cores > 0)) throw new Error('Give parallel_fraction (0–1) and cores.'); const s = 1 / ((1 - pfrac) + pfrac / cores); return { speedup: r(s, 2), limit: r(1 / (1 - pfrac || 1e-9), 2), note: 'The serial part caps the speed-up however many cores you add.' }; }
    case 'base': { const v = String(p.value ?? ''), from = n('from') || 10; const x = parseInt(v.replace(/^0[xob]/i, ''), from); if (Number.isNaN(x)) throw new Error('Give value and from (2, 8, 10 or 16).'); return { decimal: x, binary: x.toString(2), octal: x.toString(8), hex: x.toString(16).toUpperCase(), bits_needed: x.toString(2).length }; }
    case 'diode_current': { const Is = n('is_a') || 1e-12, V = n('voltage'), nn = n('ideality') || 1, T = n('temp_k') || 300; if (Number.isNaN(V)) throw new Error('Give voltage (and is_a, ideality, temp_k).'); const VT = 1.380649e-23 * T / 1.602176634e-19; const I = Is * (Math.exp(V / (nn * VT)) - 1); return { current_a: I, readable: SI(I, 'A'), thermal_voltage_mv: r(VT * 1000, 2) }; }
    case 'yield': { const A = n('die_area_cm2'), D = n('defects_per_cm2'); if (!(A > 0 && D >= 0)) throw new Error('Give die_area_cm2 and defects_per_cm2.'); const y = Math.exp(-A * D); return { yield_percent: r(y * 100, 1), model: 'Poisson: Y = e^(−A·D0)', dies_per_300mm_wafer_approx: Math.floor(Math.PI * 15 * 15 / A - Math.PI * 30 / Math.sqrt(2 * A)) }; }
    default: throw new Error('Unknown calculator. Use dynamic_power, ohm, divider, rc, transfer_time, memory_bandwidth, amdahl, base, diode_current, yield.');
  }
}

/** Entry point for the computing_reference tool. */
export async function computingReference({ mode = 'topic', query = '', calc = '', params = {} } = {}) {
  const q = String(query || '');
  if (mode === 'calc' || calc) {
    try { return { status: 'success', mode: 'calc', calculator: calc || q, result: compCalc(calc || q, params || {}) }; }
    catch (e) { return { status: 'error', mode: 'calc', message: e.message }; }
  }
  if (mode === 'material') {
    const k = q.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hit = Object.entries(MATERIALS).filter(([id, m]) => !k || id.includes(k) || m.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(k));
    return { status: 'success', mode, materials: (hit.length ? hit : Object.entries(MATERIALS)).map(([, m]) => m), units: 'band gap in eV at 300 K; mobility in cm²/(V·s)' };
  }
  if (mode === 'interface') {
    const k = q.toLowerCase();
    const hit = Object.entries(INTERFACES).filter(([name]) => !k || name.toLowerCase().includes(k) || k.split(/\s+/).some(w => w.length > 2 && name.toLowerCase().includes(w)));
    return { status: 'success', mode, interfaces: Object.fromEntries(hit.length ? hit : Object.entries(INTERFACES)) };
  }
  if (mode === 'latency') return { status: 'success', mode, ladder: LATENCY.map(([what, t]) => ({ what, typical: t })), note: 'Orders of magnitude, not benchmarks; they shift with each hardware generation.' };
  const topics = COMP_TOPICS.filter(t => t.match.test(q));
  return {
    status: 'success', mode: 'topic',
    topics: (topics.length ? topics : COMP_TOPICS.slice(0, 2)).slice(0, 4).map(({ id, title, points }) => ({ id, title, points })),
    message: 'Apply these notes to the question; show maths with computing_reference calc. Product launches, prices and the newest chips change monthly: check browse_web for anything current and cite it. For comparing devices use device_compare.',
  };
}
