import { KOI_CONFIG,createKoiMotion } from "./koi-motion.js?v=3";
import { drawKoiPond } from "./koi.js?v=3";
import { readTweaks } from "./tweaks.js?v=3";
import { scenarios,scenarioOptions } from "./koi-scenarios.js?v=3";

const byId=id=>document.getElementById(id);
const canvas=document.querySelector("canvas"),ctx=canvas.getContext("2d"),settings=readTweaks();
const config={...KOI_CONFIG},scenario=byId("scenario"),play=byId("play");
for(const name of Object.keys(scenarios)) scenario.add(new Option(name,name));
scenario.value=new URLSearchParams(location.search).get("test") || "U-turn";
let pond, last=0, running=!matchMedia("(prefers-reduced-motion: reduce)").matches;
const traces=new Map();
const trailColors=["#56a9f5","#f27c38","#e6483b","#f5b864","#ff954a","#cbd8e6","#ffd18c","#4ea9f0","#f27c38"];
function restart(){
  const options=scenarioOptions(scenario.value,Number(byId("seed").value));
  pond=createKoiMotion({...options,config});
  traces.clear(); last=0;
}
function setRunning(value){running=value; play.textContent=value?"Pause":"Play";last=0;}
function render(dt){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;traces.clear();}
  const cell=5;
  ctx.fillStyle="#070c11";ctx.fillRect(0,0,w,h);ctx.strokeStyle="#8197b20c";ctx.beginPath();
  for(let x=.5;x<w;x+=cell){ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let y=.5;y<h;y+=cell){ctx.moveTo(0,y);ctx.lineTo(w,y);}
  ctx.stroke();ctx.textAlign="center";ctx.textBaseline="middle";
  const debug=byId("overlay").checked,ui={x:w*.5,y:h*.49,rx:w*.26,ry:h*.29};
  drawKoiPond(ctx,w,h,cell,1,settings,pond,dt,ui,debug);
  for(const f of pond.fish){
    let trail=traces.get(f.id);
    if(!trail){trail=[];traces.set(f.id,trail);}
    if(!trail.length||pond.time-trail.at(-1).t>.09){
      trail.push({x:f.x,y:f.y,t:pond.time});if(trail.length>220)trail.shift();
    }
    if(!debug)continue;
    const tint=trailColors[f.id%trailColors.length];
    for(let i=1;i<trail.length;i++){
      const a=trail[i-1],b=trail[i],age=pond.time-b.t;
      ctx.globalAlpha=.10+.62*Math.max(0,1-age/18);
      ctx.strokeStyle=tint;ctx.lineWidth=1.6;
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    }
    ctx.globalAlpha=1;
    ctx.strokeStyle="#d4ab8b";
    ctx.beginPath();
    for(let i=0;i<f.joints.length;i+=3){
      const j=f.joints[i];ctx.moveTo(j.x,j.y);ctx.lineTo(j.x+j.cos*10,j.y+j.sin*10);
    }
    ctx.stroke();
    const tail=f.joints.at(-1);ctx.strokeRect(tail.x-3,tail.y-3,6,6);
  }
}
const knobs=[
 ["speedScale","Swimming speed",.25,2],["waveAmplitude","Wave amplitude",0,.12],
 ["tailFrequency","Tail frequency",.25,1.6],["spineStiffness","Bend limit per link",.06,.40],
 ["turnRadius","Turning radius",.5,2],["angularAcceleration","Angular acceleration",.15,2],
 ["wanderStrength","Wander strength",0,1.5],["separationStrength","Separation strength",0,3],
 ["boundaryStrength","Boundary strength",0,4],["densityStrength","Density preference",0,2],
 ["interfaceStrength","Interface avoidance",0,2]
];
for(const [key,name,min,max] of knobs){
  const label=document.createElement("label"),value=document.createElement("output"),input=document.createElement("input");
  label.append(name,value,input);Object.assign(input,{type:"range",min,max,step:.001,value:config[key]});
  value.value=input.value;input.oninput=()=>{value.value=input.value;pond.config[key]=config[key]=input.valueAsNumber;};
  byId("parameters").append(label);
}
for(const [key,name] of Object.entries({bodyWaves:"Body waves",tailPropulsion:"Tail propulsion",wandering:"Autonomous wandering",separation:"Fish separation",boundaries:"Boundary avoidance",densityAware:"Density awareness",interfaceAvoidance:"Central avoidance",tightTurns:"Tighter turns"})){
  const label=document.createElement("label"),input=document.createElement("input");
  input.type="checkbox";input.checked=config[key];input.onchange=()=>{pond.config[key]=config[key]=input.checked;};
  label.append(input," "+name);byId("systems").append(label);
}
byId("restart").onclick=restart;scenario.onchange=restart;byId("seed").onchange=restart;
play.onclick=()=>setRunning(!running);byId("step").onclick=()=>{setRunning(false);render(1/60);};
restart();setRunning(running);
function frame(now){
  const delta=running&&last?Math.min(.05,(now-last)/1000)*Number(byId("rate").value):0;
  last=now;
  if(delta>.05){render(delta/2);render(delta/2);}else render(delta);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
