/* KEEMZ portrait field: 112,000 depth-mapped points, rendered directly in WebGL2. */
(() => {
  const canvas = document.getElementById('portrait-field');
  if (!canvas) return;
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) { document.body.classList.add('webgl-unavailable'); return; }

  const vertex = `#version 300 es
  precision highp float;
  in vec3 aPosition; in float aSeed; in vec3 aColor;
  uniform float uTime; uniform float uPixelRatio; uniform float uAspect;
  uniform vec2 uPointer; uniform vec2 uClick; uniform float uClickTime;
  out vec3 vColor; out float vLight; out float vRipple; out float vAlpha;
  void main(){
    vec3 p=aPosition;
    float yaw=uPointer.x*0.28; float pitch=-uPointer.y*0.16;
    float cy=cos(yaw), sy=sin(yaw), cx=cos(pitch), sx=sin(pitch);
    p.xz=mat2(cy,-sy,sy,cy)*p.xz;
    p.yz=mat2(cx,-sx,sx,cx)*p.yz;
    vec2 screen=vec2(p.x/uAspect,p.y);
    float d=distance(screen,uPointer*vec2(0.78,0.88));
    float age=uTime-uClickTime;
    float clickDistance=distance(screen,uClick*vec2(0.78,0.88));
    float hole=exp(-clickDistance*clickDistance*95.0)*exp(-max(age,0.0)*2.6);
    float wobble=sin(max(age,0.0)*17.0-clickDistance*28.0)*0.5+0.5;
    vec2 away=normalize(screen-uClick*vec2(0.78,0.88)+vec2(0.0001));
    p.xy+=away*hole*(0.25+wobble*0.19);
    float idle=sin(uTime*0.75+aSeed*18.0)*0.006;
    p.z+=idle;
    float fitX=min(1.0,uAspect/0.78)*0.78;
    gl_Position=vec4(p.x*fitX,p.y*0.66,p.z*0.12,1.0);
    gl_PointSize=(1.0+aSeed*1.35)*uPixelRatio;
    vColor=aColor;
    vLight=exp(-d*d*15.0);
    float radius=age*0.95;
    vRipple=(age>0.0 && age<2.0)?(1.0-smoothstep(0.0,0.16,abs(clickDistance-radius)))*(1.0-age/2.0):0.0;
    vAlpha=0.52+aSeed*0.45;
  }`;
  const fragment = `#version 300 es
  precision highp float;
  in vec3 vColor; in float vLight; in float vRipple; in float vAlpha;
  out vec4 outColor;
  void main(){
    vec2 q=gl_PointCoord-0.5; float dotShape=length(q);
    float core=1.0-smoothstep(0.12,0.5,dotShape);
    float light=1.0+vLight*2.8+vRipple*2.2;
    vec3 color=vColor*light;
    outColor=vec4(min(color,vec3(1.0)),core*vAlpha*(0.65+vLight*0.3+vRipple*0.5));
  }`;
  function shader(type, source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;}
  let program;
  try { program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)); }
  catch(e){console.error('[KEEMZ WebGL2]',e);return;}

  const COUNT=112000, positions=new Float32Array(COUNT*3), seeds=new Float32Array(COUNT), colors=new Float32Array(COUNT*3);
  let seed=0x4b45454d; const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<COUNT;i++){
    const y=(rand()*2-1)*1.48;
    const taper=y<-.25?Math.max(.16,1-Math.pow((-y-.25)/1.23,1.15)*.68):1.0;
    const width=Math.sqrt(Math.max(.015,1-Math.pow(y/1.62,2)))*.88*taper;
    const x=(rand()*2-1)*width;
    const nx=x/(width+.0001), ny=y/1.62;
    const eyeL=Math.exp(-((x+.34)**2*34+(y-.34)**2*65));
    const eyeR=Math.exp(-((x-.34)**2*34+(y-.34)**2*65));
    const brow=Math.exp(-((Math.abs(x)-.34)**2*18+(y-.54)**2*28));
    const nose=Math.exp(-(x*x*22+(y-.02)**2*5));
    const noseTip=Math.exp(-(x*x*25+(y+.12)**2*38));
    const cheek=Math.exp(-((Math.abs(x)-.57)**2*12+(y+.05)**2*8));
    const mouth=Math.exp(-(x*x*30+(y+.43)**2*65));
    const chin=Math.exp(-(x*x*9+(y+.72)**2*14));
    const beardMask=y<-.40 ? 1 : 0;
    const curl=(rand()-.5)*.12+Math.sin(x*38+y*31)*.025+Math.cos(x*61-y*22)*.018;
    let z=.10+.26*Math.sqrt(Math.max(0,1-nx*nx-ny*ny*.48));
    z-=eyeL*.17+eyeR*.17; z+=brow*.09+nose*.28+noseTip*.16+cheek*.07+chin*.05-mouth*.09;
    z+=beardMask*(.055+curl);
    positions.set([x,y,z],i*3); seeds[i]=rand();
    const shade=beardMask ? .36+rand()*.30 : .52+rand()*.42;
    const glint=rand()>.992?1.0:shade;
    colors.set([glint,glint,glint],i*3);
  }
  const vao=gl.createVertexArray();gl.bindVertexArray(vao);
  function attribute(name,data,size){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
  attribute('aPosition',positions,3);attribute('aSeed',seeds,1);attribute('aColor',colors,3);
  gl.bindVertexArray(null);
  const loc={time:gl.getUniformLocation(program,'uTime'),pixel:gl.getUniformLocation(program,'uPixelRatio'),aspect:gl.getUniformLocation(program,'uAspect'),pointer:gl.getUniformLocation(program,'uPointer'),click:gl.getUniformLocation(program,'uClick'),clickTime:gl.getUniformLocation(program,'uClickTime')};
  const pointer=[0,0], target=[0,0], click=[0,0]; let clickTime=-10, start=performance.now(), raf=0, visible=true;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function resize(){const dpr=Math.min(devicePixelRatio||1,1.6);canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr);gl.viewport(0,0,canvas.width,canvas.height);}
  function move(e){target[0]=(e.clientX/innerWidth-.5)*2;target[1]=-(e.clientY/innerHeight-.5)*2;}
  function hit(e){move(e);click[0]=target[0];click[1]=target[1];clickTime=(performance.now()-start)/1000;}
  window.addEventListener('pointermove',move,{passive:true});window.addEventListener('pointerdown',hit,{passive:true});window.addEventListener('resize',resize,{passive:true});
  document.addEventListener('visibilitychange',()=>{visible=!document.hidden;if(visible&&!reduced.matches)loop();else cancelAnimationFrame(raf);});
  function draw(){const t=(performance.now()-start)/1000;pointer[0]+=(target[0]-pointer[0])*.075;pointer[1]+=(target[1]-pointer[1])*.075;gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.useProgram(program);gl.bindVertexArray(vao);gl.uniform1f(loc.time,t);gl.uniform1f(loc.pixel,Math.min(devicePixelRatio||1,1.6));gl.uniform1f(loc.aspect,Math.max(.65,Math.min(1.8,innerWidth/innerHeight)));gl.uniform2f(loc.pointer,pointer[0],pointer[1]);gl.uniform2f(loc.click,click[0],click[1]);gl.uniform1f(loc.clickTime,clickTime);gl.drawArrays(gl.POINTS,0,COUNT);gl.bindVertexArray(null);}
  function loop(){if(!visible||reduced.matches)return;draw();raf=requestAnimationFrame(loop);}
  resize();draw();if(!reduced.matches)loop();else reduced.addEventListener?.('change',()=>{if(!reduced.matches)loop();else cancelAnimationFrame(raf);});
  canvas.dataset.points=String(COUNT);canvas.dataset.renderer='webgl2';
})();
