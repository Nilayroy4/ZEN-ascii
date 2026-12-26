import {createKoiMotion,updateKoiMotion} from './koi-motion.js?v=3';
import {readTweaks} from './tweaks.js?v=3';
import {scenarioOptions,scenarios} from './koi-scenarios.js?v=3';
import {school} from './koi.js?v=3';
const settings=readTweaks();
for(const name of Object.keys(scenarios)){
 const w=name==='Complete pond'?1865:1600,h=900;
 const pond=createKoiMotion(scenarioOptions(name,938207));
 const ui={x:w*.5,y:h*.48,rx:w*.24,ry:h*.29};
 let outside=0,longest=0,angles=[],tail=[],maxCurve=0,vis=0;
 const overlaps=new Map();
 for(let n=0;n<(name==='Complete pond'?36000:1800);n++){
  updateKoiMotion(pond,school,w,h,settings,1/60,ui,[]);
  for(const f of pond.fish){
   const mid=f.joints[Math.floor(f.joints.length/2)];
   if(f.joints.some(j=>j.x<0||j.x>w||j.y<0||j.y>h))outside++;
   for(let i=1;i<f.joints.length;i++){
    const a=f.joints[i-1],b=f.joints[i],l=Math.hypot(a.x-b.x,a.y-b.y);
    if(!Number.isFinite(l)||Math.abs(l-f.length/(f.joints.length-1))>1e-7)throw Error(name+' spine');
   }
   for(const g of pond.fish) if(g.id<f.id){
    const q=g.joints[Math.floor(g.joints.length/2)],key=f.id*10+g.id;
    const d=Math.hypot(mid.x-q.x,mid.y-q.y);
    const age=d<(f.length+g.length)*.10?(overlaps.get(key)||0)+1/60:0;
    overlaps.set(key,age);longest=Math.max(age,longest);
   }
  }
  if(n%120===0&&name==='U-turn'){angles.push(Math.round(pond.fish[0].heading*180/Math.PI));tail.push(Math.round(Math.atan2(pond.fish[0].joints.at(-1).sin,pond.fish[0].joints.at(-1).cos)*180/Math.PI));}
 }
 console.log(name,JSON.stringify({outside,longest,angles,tail}));
}
