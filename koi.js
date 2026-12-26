import { KOI_CONFIG, updateKoiMotion } from "./koi-motion.js?v=3";
import { ink, koiArt } from "./koi-art.js?v=3";

const glyphs = "o+8%Sx:.";
const darkInk = new Set(["#121e33", "#192b4a", "#0f2b75"]);

// Sample by distance along the reference centerline so every cross-section
// keeps its width and fin placement when the spine bends.
function traceBackbone(points) {
  const samples=[];
  let distance=0;
  for(let i=0;i<points.length-1;i++) {
    const a=points[Math.max(0,i-1)], b=points[i], c=points[i+1], d=points[Math.min(points.length-1,i+2)];
    for(let j=i?1:0;j<=24;j++) {
      const t=j/24;
      const coord=k=>b[k]+.5*t*((c[k]-a[k])+t*((2*a[k]-5*b[k]+4*c[k]-d[k])+t*(3*b[k]-a[k]-3*c[k]+d[k])));
      const x=coord(0), y=coord(1), prev=samples.at(-1);
      if(prev) distance+=Math.hypot(x-prev.x,y-prev.y);
      samples.push({x,y,distance});
    }
  }
  const frames=[];
  let i=1;
  for(let n=0;n<=Math.ceil(distance);n++) {
    while(i<samples.length-1 && samples[i].distance<n) i++;
    const a=samples[i-1], b=samples[i], ds=b.distance-a.distance;
    const tx=(b.x-a.x)/ds, ty=(b.y-a.y)/ds;
    frames.push({x:a.x+(n-a.distance)*tx,y:a.y+(n-a.distance)*ty,tx,ty});
  }
  return {frames,length:distance};
}

function bodyMask(art,frames,length,radius) {
  const step=2, half=Math.ceil((radius+length*.65)/step)+2;
  const width=half*2+1, mask=new Uint8Array(width*width);
  const paintCodes=new Uint8Array(mask.length), grain=new Float32Array(mask.length);
  for(let col=1;col<width-1;col++) {
    const distance=length*.5-(col-half)*step;
    const index=Math.max(0,Math.min(frames.length-1,Math.round(distance)));
    const frame=frames[index], offset=distance-index;
    for(let row=1;row<width-1;row++) {
      const cross=(row-half)*step;
      const u=Math.floor((frame.x+offset*frame.tx+cross*frame.ty)/4);
      const v=Math.floor((frame.y+offset*frame.ty-cross*frame.tx)/4);
      const paint=art.rows[v]?.[u];
      if(paint && paint!==" ") {
        const key=row*width+col;
        mask[key]=1;
        paintCodes[key]=parseInt(paint,36)+1;
        grain[key]=hash(u,v);
      }
    }
  }
  const neighbors=[-width-1,-width,-width+1,-1,1,width-1,width,width+1];
  let largest=[];
  for(let seed=0;seed<mask.length;seed++) {
    if(mask[seed]!==1) continue;
    const component=[seed];
    mask[seed]=2;
    for(let j=0;j<component.length;j++) {
      for(const offset of neighbors) {
        const key=component[j]+offset;
        if(mask[key]===1) {mask[key]=2; component.push(key);}
      }
    }
    if(component.length>largest.length) largest=component;
  }
  mask.fill(0);
  let reach=0;
  for(const key of largest) {
    mask[key]=1;
    const along=(key%width-half)*step,cross=(Math.floor(key/width)-half)*step;
    reach=Math.max(reach,Math.hypot(Math.max(0,Math.abs(along)-length*.5),cross));
  }
  for(let i=0;i<mask.length;i++) if(!mask[i]) paintCodes[i]=0;
  return {paintCodes,grain,width,half,step,reach};
}

const templates=new Map();
function buildTemplate(variant) {
  if(templates.has(variant)) return templates.get(variant);
  const art=koiArt[variant];
  const {frames,length}=traceBackbone(art.backbone);
  const width=Math.max(...art.rows.map(row=>row.length))*4;
  const [hx,hy]=art.backbone[0], [tx,ty]=art.backbone.at(-1);
  const cx=(hx+tx)/2, cy=(hy+ty)/2;
  const radius=Math.max(...[0,width].flatMap(x=>[0,art.rows.length*4].map(y=>Math.hypot(x-cx,y-cy))));
  const entry={baseLength:length,skin:bodyMask(art,frames,length,radius)};
  templates.set(variant,entry);
  return entry;
}

// Pond roster preserving Stillwater's size hierarchy and unique blue koi:
// [variant, referenceLength, u, v, heading]
const roster=[
  ["blue",   295, .82, .28,  1.87],
  ["kohaku", 415, .25, .34,  1.94],
  ["showa",  330, .74, .70, -1.57],
  ["tancho", 275, .25, .67,   .45],
  ["kohaku", 185, .49, .14,  2.81],
  ["showa",  135, .90, .48,  2.55],
  ["tancho",  95, .12, .58,   .75],
  ["showa",  185, .57, .88,  2.81],
  ["kohaku",  95, .37, .80,   .75]
];

export const school=roster.map(([variant,length,u,v,heading])=>{
  const {baseLength,skin}=buildTemplate(variant);
  const ratio=length/baseLength;
  return {
    variant, length, heading, u, v,
    body:{...skin, step:skin.step*ratio, reach:skin.reach*ratio}
  };
});

const pads = [
  [.084,.15,1,false], [.645,.215,.98,true], [.724,.098,.90,false], [.09,.80,.98,true],
  [.137,.855,.44,false], [.92,.80,.82,false]
];

const lotusInk = ["#c96b20","#e29a28","#f4ca48","#9c4e54","#c66b6e","#de9391","#f2c6c2","#fcece6"];
const lotusRows = [
  "          63",
  "         666   37",
  "    773 37777 477",
  "    667 666673666",
  "    7666565566666  464",
  "    666667666666637665",
  "653  6666622666665666",
  "766666662211226665666",
  "67676676222222576566",
  " 667656641212066656",
  "  676466660067765446664",
  "   5655667767766556666",
  "     3445666654455666",
  "    655445554444556",
  "   6666555345555",
  "   7666553 66556",
  "   66653   566663",
  "             466"
];

function hash(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export function drawKoiPond(ctx, width, height, cell, pixel, settings, pond, seconds, ui, debug) {
  const field = Math.min(width,height);
  const floating=pads.map(([u,v,size,flower],index)=>{
    const r=Math.max(cell*2.3,field*.073*size);
    return {x:width*u+Math.sin(pond.time*.21+index)*r*.11,
      y:height*v+Math.cos(pond.time*.17+index)*r*.10,r,flower};
  });
  updateKoiMotion(pond,school,width,height,settings,seconds,ui,floating);
  const time=pond.time;
  const stride = Math.ceil(width / cell) + 4;
  const tiles = new Map();
  function put(x,y,color,glyph,alpha,thin=false) {
    const col = Math.floor(x / cell), row = Math.floor(y / cell);
    if (col < 0 || row < 0 || col * cell >= width || row * cell >= height) return;
    const key = row * stride + col;
    if (thin && tiles.has(key)) return;
    tiles.set(key, {col,row,color,glyph,alpha,thin});
  }
  function ripples(x,y,r,t,rotation,color) {
    for (let ring=0;ring<2;ring++) {
      const wave = (t * .25 + ring * .5) % 1;
      const radius = r * (.87 + wave*.32);
      for (let step=0;step<=16;step++) {
        const angle = rotation + step*.079 + ring*.20;
        put(x + Math.cos(angle)*radius,y + Math.sin(angle)*radius*.76,color,step%3 ? "." : ":",.39*(1-wave));
      }
    }
  }
  for(const wake of pond.wakes) {
    const age=time-wake.time, radius=wake.length*(.048+.088*age);
    const opacity=wake.strength*(1-age/3.15)*Math.min(1,age*5);
    const segments=Math.max(6,Math.ceil(radius*1.4/cell));
    for(let j=1;j<segments;j++) {
      const angle=-1.25+2.5*j/segments;
      const along=-radius*Math.cos(angle), across=radius*Math.sin(angle);
      put(wake.x+along*wake.cos-across*wake.sin,wake.y+along*wake.sin+across*wake.cos,
        "#b4d0d2",":",opacity*Math.sin(Math.PI*j/segments));
    }
  }
  for(const fish of pond.fish) {
    const {art,scale,joints,phase}=fish;
    const skin=art.body;
    const pad=(skin.reach+skin.step)*scale;
    let left=width,right=0,top=height,bottom=0;
    for(const j of joints){
      left=Math.min(left,j.x-pad);right=Math.max(right,j.x+pad);
      top=Math.min(top,j.y-pad);bottom=Math.max(bottom,j.y+pad);
    }
    const last=joints.length-1, linkLength=art.length/last;
    const curved = (fish.maxBend || 0) > 1.0;
    for(let row=Math.max(0,Math.floor(top/cell));row<Math.min(height,bottom)/cell;row++){
      for(let col=Math.max(0,Math.floor(left/cell));col<Math.min(width,right)/cell;col++){
        const x=(col+.5)*cell,y=(row+.5)*cell;
        let lo=0;
        if(!curved){
          let hi=last;
          // Fast monotonic bracket search when spine bend is gentle.
          while(lo<hi){
            const mid=(lo+hi+1)>>1,j=joints[mid];
            if((j.x-x)*j.cos+(j.y-y)*j.sin>=0)lo=mid;
            else hi=mid-1;
          }
        }else{
          // Coarse-to-fine nearest-joint bracket for tight U-turns and S-curves.
          let bestJ=0,bestD=Infinity;
          for(let k=0;k<=last;k+=4){
            const j=joints[k],dd=(j.x-x)*(j.x-x)+(j.y-y)*(j.y-y);
            if(dd<bestD){bestD=dd;bestJ=k;}
          }
          const kTail=last;
          if((joints[kTail].x-x)*(joints[kTail].x-x)+(joints[kTail].y-y)*(joints[kTail].y-y)<bestD){
            bestD=(joints[kTail].x-x)*(joints[kTail].x-x)+(joints[kTail].y-y)*(joints[kTail].y-y);
            bestJ=kTail;
          }
          const loK=Math.max(0,bestJ-3),hiK=Math.min(last,bestJ+3);
          for(let k=loK;k<=hiK;k++){
            const j=joints[k],dd=(j.x-x)*(j.x-x)+(j.y-y)*(j.y-y);
            if(dd<bestD){bestD=dd;bestJ=k;}
          }
          const jb=joints[bestJ];
          const db=(jb.x-x)*jb.cos+(jb.y-y)*jb.sin;
          lo=db<0&&bestJ>0?bestJ-1:bestJ;
        }
        const a=joints[lo];
        const d=((a.x-x)*a.cos+(a.y-y)*a.sin)/scale;
        let distance=lo*linkLength+d;
        let cross=((a.x-x)*a.sin-(a.y-y)*a.cos)/scale;
        if(lo<last&&d>0){
          const b=joints[lo+1];
          const end=((b.x-x)*b.cos+(b.y-y)*b.sin)/scale;
          const weight=d-end>1e-8?Math.max(0,Math.min(1,d/(d-end))):0;
          distance=(lo+weight)*linkLength;
          cross+=weight*(((b.x-x)*b.sin-(b.y-y)*b.cos)/scale-cross);
        }
        // Continuous phase-delayed flex along the tail fin lobes behind the tail fork.
        if(distance>art.length&&fish.tailFlex){
          const tip=(distance-art.length)/art.length;
          cross-=fish.tailFlex*art.length*tip*(1+tip*2.2);
        }
        // Subtle independent paddling for the painted pectoral patch.
        const side=Math.sign(cross);
        const fin=Math.max(0,1-Math.abs(distance/art.length-.35)/.15)*
          Math.max(0,Math.min(1,(Math.abs(cross)/art.length-.10)/.12));
        if(fin>0){
          const paddle=Math.sin(time*3.1+fish.id*1.9+side*.95)*Math.min(1,settings.flap);
          const flare=Math.max(0,side*fish.angularVel)*Math.min(1,settings.flap);
          const bend=KOI_CONFIG.finIntensity*fin;
          distance-=art.length*bend*(1-fish.wave+.35*paddle);
          cross*=1-bend*(flare*2+.7*paddle);
        }
        // Slim torso slightly for a sleeker profile while preserving tail fin sweep.
        const slim=1.16-.08*Math.max(0,Math.min(1,(distance/art.length-.72)/.28));
        const atlasX=skin.half+(art.length*.5-distance)/skin.step;
        const atlasY=skin.half+cross*slim/skin.step;
        const u=Math.round(atlasX),v=Math.round(atlasY);
        if(u<1||u>=skin.width-1||v<1||v>=skin.width-1)continue;
        let key=v*skin.width+u,color=skin.paintCodes[key],coverage=1;
        // Sample the grid cell's footprint in texture space. Narrow markings
        // fade in or out at cell edges instead of blinking as the fish moves.
        const tap=Math.min(4,cell/(scale*skin.step)*.34);
        const left=v*skin.width+Math.max(0,Math.round(atlasX-tap));
        const right=v*skin.width+Math.min(skin.width-1,Math.round(atlasX+tap));
        const top=Math.max(0,Math.round(atlasY-tap))*skin.width+u;
        const bottom=Math.min(skin.width-1,Math.round(atlasY+tap))*skin.width+u;
        const neighbors=Number(Boolean(skin.paintCodes[left]))+Number(Boolean(skin.paintCodes[right]))+
          Number(Boolean(skin.paintCodes[top]))+Number(Boolean(skin.paintCodes[bottom]));
        if(color) coverage=.72+.07*neighbors;
        else {
          if(neighbors<2)continue;
          key=skin.paintCodes[left]?left:skin.paintCodes[right]?right:skin.paintCodes[top]?top:bottom;
          color=skin.paintCodes[key];
          coverage=.13*neighbors;
        }
        const grain=skin.grain[key];
        const tone=.98-settings.fade*.09*(1-Math.min(1,art.length/235))
          -settings.shimmer*.06*(1+Math.sin(phase+grain));
        put(x,y,ink[color-1],grain>1-settings.sparkle*.25?"+":glyphs[Math.floor(grain*6)],tone*coverage);
      }
    }
    // Delicate curved ASCII barbels anchored to the snout heading.
    if(fish.length>=68){
      const head=joints[0], fx=head.cos, fy=head.sin, nx=-fy, ny=fx;
      const steps=Math.min(7,Math.max(3,Math.round(fish.length*.052/cell)));
      for(const side of [-1,1]){
        for(let i=0;i<=steps;i++){
          const u=i/steps;
          const along=(-.010+.058*Math.pow(u,.85))*fish.length;
          const across=side*(.028+.050*u*u+.014*u)*fish.length;
          const df=.049, ds=side*(.108*u+.014);
          const sx=fx*df+nx*ds, sy=fy*df+ny*ds;
          let g=i===steps?".":Math.abs(sy)<Math.abs(sx)*.36?"-":Math.abs(sx)<Math.abs(sy)*.36?"|":sx*sy<0?"/":"\\";
          put(head.x+fx*along+nx*across,head.y+fy*along+ny*across,"#e8d8be",g,.84*(1-.25*u),true);
        }
      }
    }
  }

  floating.forEach(({x,y,r,flower},index) => {
    const cut=index*1.67+Math.sin(time*.14)*.09;
    ripples(x,y,r*1.53,time+index,cut+1.6,"#7d9b9c");
    for (let row=Math.floor((y-r)/cell);row<=Math.floor((y+r)/cell);row++) {
      for (let col=Math.floor((x-r)/cell);col<=Math.floor((x+r)/cell);col++) {
        const px=(col+.5)*cell,py=(row+.5)*cell;
        const dx=(px-x)/r,dy=(py-y)/(r*.82);
        const a=Math.atan2(dy,dx),distance=Math.hypot(dx,dy);
        const gap=Math.atan2(Math.sin(a-cut),Math.cos(a-cut));
        const vein=Math.cos(a*9+distance*1.6);
        const grain=hash(col,row);
        if (distance<.98+Math.sin(a*9)*.025 && !(Math.abs(gap)<.19 && distance>.14)) {
          const color=vein>.90?"#3c662f":distance>.84?"#a0ac46":grain>.59?"#829e42":"#5f853c";
          put(px,py,color,vein>.9?"/":glyphs[Math.floor(grain*glyphs.length)],.8);
        }
      }
    }
    if (flower) {
      // Exact square-cell lotus blossom reconstructed from the reference artwork.
      const step = Math.max(cell * .72, r * 1.56 / 22);
      const fx = x + r * .46, fy = y - r * .06;
      const cx = 10.5, cy = 8.5;
      const halfW = 11.5 * step, halfH = 9.5 * step;
      for (let row = Math.floor((fy - halfH) / cell); row <= Math.ceil((fy + halfH) / cell); row++) {
        for (let col = Math.floor((fx - halfW) / cell); col <= Math.ceil((fx + halfW) / cell); col++) {
          const px = (col + .5) * cell, py = (row + .5) * cell;
          const u = Math.round(cx + (px - fx) / step);
          const v = Math.round(cy + (py - fy) / step);
          const ch = lotusRows[v]?.[u];
          if (!ch || ch === " ") continue;
          const idx = Number(ch);
          put(px, py, lotusInk[idx], idx < 3 ? "*" : "+", .98);
        }
      }
    }
  });

  ctx.font=cell*.79+"px monospace";
  for (const {col,row,color,glyph,alpha,thin} of tiles.values()) {
    const x=col*cell,y=row*cell;
    if (thin) {
      ctx.globalAlpha=alpha;
      ctx.fillStyle=color;
      ctx.fillText(glyph,x+cell/2,y+cell/2,cell*.85);
      continue;
    }
    ctx.fillStyle=color;
    ctx.globalAlpha=alpha*(glyph==="." || glyph===":" ? .62 : .95);
    ctx.fillRect(x+pixel,y+pixel,cell-1.5*pixel,cell-1.5*pixel);
    ctx.globalAlpha=Math.min(1,alpha*(darkInk.has(color)?.46:.42));
    ctx.fillStyle=darkInk.has(color)?"#7aa0cb":(glyph==="." || glyph===":" ? "#cadad6" : "#111e26");
    ctx.fillText(glyph,x+cell/2,y+cell/2,cell*.80);
  }
  ctx.globalAlpha=1;
  if(debug) drawMotionDebug(ctx,pond,ui);
}

function drawMotionDebug(ctx,pond,ui) {
  ctx.save();
  ctx.lineWidth=1;
  ctx.strokeStyle="#7aabba";
  ctx.setLineDash([5,5]);
  ctx.beginPath();
  ctx.ellipse(ui.x,ui.y,ui.rx,ui.ry,0,0,Math.PI*2);
  ctx.stroke();
  ctx.setLineDash([]);
  if(pond.fish.length){
    ctx.strokeStyle="#a2b17d66";
    const ref=pond.fish[0];
    const wall=Math.min(Math.min(pond.width,pond.height)*.38,Math.max(44,ref.length*1.0));
    ctx.strokeRect(wall,wall,pond.width-2*wall,pond.height-2*wall);
  }
  ctx.font="11px monospace";
  ctx.textAlign="left";
  ctx.textBaseline="bottom";
  for(const f of pond.fish){
    ctx.strokeStyle="#6cdad2";
    ctx.beginPath();
    ctx.moveTo(f.x,f.y);
    for(const j of f.joints) ctx.lineTo(j.x,j.y);
    ctx.stroke();
    ctx.fillStyle="#b8fff2";
    for(const j of f.joints) ctx.fillRect(j.x-1,j.y-1,3,3);
    ctx.strokeStyle="#e6d083";
    ctx.beginPath();
    ctx.moveTo(f.x,f.y);ctx.lineTo(f.x+f.vx,f.y+f.vy);
    ctx.moveTo(f.x,f.y);ctx.lineTo(f.x+Math.cos(f.heading)*24,f.y+Math.sin(f.heading)*24);
    ctx.stroke();
    ctx.strokeStyle="#699bc3";
    ctx.setLineDash([4,4]);ctx.beginPath();
    ctx.moveTo(f.x,f.y);ctx.lineTo(f.goalX,f.goalY);
    ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle="#9edafa";ctx.fillRect(f.goalX-3,f.goalY-3,6,6);
    ctx.beginPath();
    ctx.moveTo(f.x,f.y);
    let x=f.x,y=f.y;
    for(let i=1;i<=14;i++){
      const angle=f.heading+f.angularVel*(i-.5)*.10;
      x+=Math.cos(angle)*f.speed*.10;
      y+=Math.sin(angle)*f.speed*.10;
      ctx.lineTo(x,y);
    }
    ctx.stroke();
    ctx.strokeStyle="#699bc355";
    for(const j of [f.joints[0],f.joints[Math.floor(f.joints.length/2)],f.joints.at(-1)]){
      ctx.beginPath();ctx.arc(j.x,j.y,f.length*KOI_CONFIG.separationDistance/3,0,Math.PI*2);ctx.stroke();
    }
    ctx.fillStyle="#b8d9d2cc";
    ctx.fillText(`${f.state} · κ${(f.angularVel*f.length/Math.max(1,f.speed)).toFixed(2)}`,f.x+12,f.y-10);
  }
  ctx.restore();
}

