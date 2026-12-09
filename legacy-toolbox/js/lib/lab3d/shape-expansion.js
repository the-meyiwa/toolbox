import * as THREE from 'three';
import { ParametricGeometry } from 'three/examples/jsm/geometries/ParametricGeometry.js';
import { EXPANDED_SHAPE_INDEX } from './shape-expansion-index.js';

const TAU = 2 * Math.PI;
const definitions = {
  width: [0.3, 0.02, 5], height: [0.3, 0.02, 5], depth: [0.15, 0.01, 5],
  radius: [0.15, 0.02, 3], top: [0.08, 0.001, 3], wall: [0.025, 0.001, 1],
  tube: [0.015, 0.001, 0.5], waves: [4, 1, 12], turns: [2, 0.25, 8],
};
function profile(points, depth, hole) {
  const shape = new THREE.Shape(points.map(p => new THREE.Vector2(...p)));
  if (hole) shape.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(...p))));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}
function section(id, q) {
  const w = q.width / 2, h = q.height / 2, t = Math.min(q.wall, w * 0.8, h * 0.8);
  const outer = [[-w,-h],[w,-h],[w,h],[-w,h]];
  if (id === 'rectangular-frame') return profile(outer, q.depth, [[-w+t,-h+t],[-w+t,h-t],[w-t,h-t],[w-t,-h+t]]);
  if (id === 'i-beam') return profile([[-w,-h],[w,-h],[w,-h+t],[t/2,-h+t],[t/2,h-t],[w,h-t],[w,h],[-w,h],[-w,h-t],[-t/2,h-t],[-t/2,-h+t],[-w,-h+t]], q.depth);
  if (id === 't-beam') return profile([[-t/2,-h],[t/2,-h],[t/2,h-t],[w,h-t],[w,h],[-w,h],[-w,h-t],[-t/2,h-t]], q.depth);
  if (id === 'u-channel') return profile([[-w,-h],[w,-h],[w,h],[w-t,h],[w-t,-h+t],[-w+t,-h+t],[-w+t,h],[-w,h]], q.depth);
  return profile([[-t/2,-h],[t/2,-h],[t/2,-t/2],[w,-t/2],[w,t/2],[t/2,t/2],[t/2,h],[-t/2,h],[-t/2,t/2],[-w,t/2],[-w,-t/2],[-t/2,-t/2]], q.depth);
}
function build(id, q) {
  if (id === 'ellipsoid') return new THREE.SphereGeometry(1, 48, 32).scale(q.width/2,q.height/2,q.depth/2);
  if (id === 'frustum' || id === 'pyramid-frustum') return new THREE.CylinderGeometry(q.top,q.radius,q.height,id === 'frustum' ? 48 : 4);
  const sides = { 'triangular-prism': 3, 'pentagonal-prism': 5, 'octagonal-prism': 8 }[id];
  if (sides) return new THREE.CylinderGeometry(q.radius,q.radius,q.height,sides);
  if (['i-beam','t-beam','u-channel','rectangular-frame','cross-beam'].includes(id)) return section(id,q);
  if (id === 'annulus' || id === 'arch') {
    const points = [], angle = id === 'arch' ? Math.PI : TAU;
    const inner = Math.max(q.radius * 0.05, q.radius - q.wall);
    for (let i=0;i<=64;i++) points.push([q.radius*Math.cos(i*angle/64),q.radius*Math.sin(i*angle/64)]);
    for (let i=64;i>=0;i--) points.push([inner*Math.cos(i*angle/64),inner*Math.sin(i*angle/64)]);
    return profile(points,q.depth);
  }
  if (id === 'pipe-elbow') return new THREE.TorusGeometry(q.radius,Math.min(q.tube,q.radius*0.8),16,48,Math.PI/2);
  if (['helical-tube','conical-spiral','lissajous-knot'].includes(id)) {
    class Path extends THREE.Curve {
      getPoint(t,target=new THREE.Vector3()) {
        const a=TAU*t;
        if (id === 'lissajous-knot') return target.set(q.radius*Math.sin(3*a+Math.PI/2),q.radius*Math.sin(2*a),q.radius*Math.sin(Math.round(q.waves)*a));
        const r=q.radius*(id==='conical-spiral' ? 1-t*0.9 : 1);
        return target.set(r*Math.cos(a*q.turns),q.height*t,r*Math.sin(a*q.turns));
      }
    }
    return new THREE.TubeGeometry(new Path(),256,Math.min(q.tube,q.radius/3),12,id==='lissajous-knot');
  }
  return new ParametricGeometry((u,v,t) => {
    const a=u*TAU, x=(u-0.5)*(q.width||1), z=(v-0.5)*(q.depth||1);
    if(id==='paraboloid') return t.set(q.radius*v*Math.cos(a),q.height*v*v,q.radius*v*Math.sin(a));
    if(id==='catenoid') { const r=q.radius*Math.cosh((v-0.5)*2); return t.set(r*Math.cos(a),q.height*(v-0.5),r*Math.sin(a)); }
    if(id==='hyperbolic-paraboloid') return t.set(x,q.height*(4*(u-0.5)**2-4*(v-0.5)**2),z);
    if(id==='ripple-disc') return t.set(q.radius*v*Math.cos(a),q.height*Math.cos(v*TAU*q.waves)/2,q.radius*v*Math.sin(a));
    if(id==='twisted-column') { const b=a+v*TAU*q.turns, r=q.radius*(0.8+0.2*Math.cos(4*a)); return t.set(r*Math.cos(b),q.height*v,r*Math.sin(b)); }
    return t.set(x,q.height*Math.sin(u*TAU*q.waves)*(id==='sine-surface'?Math.cos(v*TAU*q.waves):1)/2,z);
  },96,48);
}
export const EXPANDED_SHAPES = EXPANDED_SHAPE_INDEX.map(([id, keys], i) => ({
  id, name: id.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join(' '),
  level: i < 6 ? 'basic' : i < 14 ? 'intermediate' : 'advanced', aliases: [id.replaceAll('-', ' ')],
  doubleSided: true,
  params: Object.fromEntries(keys.map(key => { const [value,min,max]=definitions[key]; return [key,{label:key[0].toUpperCase()+key.slice(1),default:value,min,max,step:key==='waves'?1:0.01,...(!['waves','turns'].includes(key)?{unit:'m'}:{})}]; })),
  build: q => build(id,q),
}));
