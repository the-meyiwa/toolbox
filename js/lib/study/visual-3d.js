// Uses Toolbox's shared on-demand viewer; loaded only after the learner opens 3D.
export async function mountLesson3D(host,spec,signal){
 const {Viewer3D,THREE}=await import('../viewer3d.js');if(signal.aborted)return()=>{};
 const viewer=new Viewer3D(host,{background:0xffffff,ground:false,autoRotate:false,realism:false,renderOnDemand:true});
 const group=new THREE.Group();viewer.scene.add(group);
 try{
  const add=(geometry,color,position,label)=>{const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.7}));mesh.position.set(...position);mesh.name=label;group.add(mesh);viewer.registerPickable(mesh);return mesh;};
  if(spec.model==='water'){
   const angle=104.5*Math.PI/180;add(new THREE.SphereGeometry(.35,24,16),0x9c514e,[0,0,0],'Oxygen');
   for(const sign of [-1,1]){const v=new THREE.Vector3(Math.cos(angle/2),sign*Math.sin(angle/2),0);add(new THREE.SphereGeometry(.21,20,14),0xdddddd,v.toArray(),'Hydrogen');const bond=add(new THREE.CylinderGeometry(.065,.065,1,12),0x888888,v.clone().multiplyScalar(.5).toArray(),'O–H bond');bond.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v);}
  }else if(spec.model==='unit-cell'){
   for(let x=0;x<3;x++)for(let y=0;y<3;y++)for(let z=0;z<3;z++)add(new THREE.SphereGeometry(.15,14,10),(x+y+z)%2?0x8ea9b2:0xc5b69d,[x-1,y-1,z-1],(x+y+z)%2?'Ion type A':'Ion type B');
  }else if(spec.model==='body-system'){
   const [index,{GLTFLoader},{DRACOLoader}]=await Promise.all([fetch('/anatomy/index.json',{signal}).then(r=>{if(!r.ok)throw Error('Anatomy atlas unavailable.');return r.json();}),import('three/examples/jsm/loaders/GLTFLoader.js'),import('three/examples/jsm/loaders/DRACOLoader.js')]);
   const file=index.systems[spec.system]?.file;if(!/^[a-z]+\.glb$/.test(file||''))throw Error('This anatomical system is unavailable.');
   const draco=new DRACOLoader();draco.setDecoderPath('/draco/');const loader=new GLTFLoader();loader.setDRACOLoader(draco);
   try{const response=await fetch(`/anatomy/${file}`,{signal});if(!response.ok)throw Error('The anatomical model could not be loaded.');const loaded=await loader.parseAsync(await response.arrayBuffer(),'/anatomy/');if(signal.aborted){viewer.dispose();loaded.scene.traverse(o=>{o.geometry?.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material?.dispose();});return()=>{};}group.add(loaded.scene);loaded.scene.traverse(o=>{if(o.isMesh){o.userData.studyLabel=index.structures.find(p=>p.id===o.name.match(/FMA\d+/)?.[0])?.name||'Anatomical structure';viewer.registerPickable(o);}});}finally{draco.dispose();}
  }else add(spec.model==='cube'?new THREE.BoxGeometry(1,1,1):new THREE.SphereGeometry(.7,32,20),0x9eafb4,[0,0,0],spec.model);
  if(signal.aborted){viewer.dispose();return()=>{};}
  const result=document.createElement('p');result.className='st-visual-selection';result.setAttribute('role','status');host.after(result);viewer.onSelect(obj=>{result.textContent=obj?.name?`Selected: ${obj.userData.studyLabel||obj.name}`:'';});viewer.frame(group);
  return ()=>{viewer.dispose();result.remove();};
 }catch(error){viewer.dispose();throw error;}
}
