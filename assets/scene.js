/* KEEMZ: depth-mapped point portrait sampled from the original, face-preserved photo. */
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
    float yaw=uPointer.x*0.24; float pitch=-uPointer.y*0.12;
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
    p.xy+=away*hole*(0.22+wobble*0.16);
    p.z+=sin(uTime*0.7+aSeed*18.0)*0.004;
    float fitX=min(1.0,uAspect/0.78)*0.78;
    gl_Position=vec4(p.x*fitX,p.y*0.66,p.z*0.12,1.0);
    gl_PointSize=(1.0+aSeed*1.3)*uPixelRatio;
    vColor=aColor;
    vLight=exp(-d*d*15.0);
    float radius=age*0.95;
    vRipple=(age>0.0 && age<2.0)?(1.0-smoothstep(0.0,0.16,abs(clickDistance-radius)))*(1.0-age/2.0):0.0;
    vAlpha=0.5+aSeed*0.48;
  }`;
  const fragment = `#version 300 es
  precision highp float;
  in vec3 vColor; in float vLight; in float vRipple; in float vAlpha;
  out vec4 outColor;
  void main(){
    float r=length(gl_PointCoord-0.5);
    float core=1.0-smoothstep(0.12,0.5,r);
    float light=1.0+vLight*2.8+vRipple*2.2;
    outColor=vec4(min(vColor*light,vec3(1.0)),core*vAlpha*(0.68+vLight*0.3+vRipple*0.5));
  }`;
  function shader(type, source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;}
  let program;
  try { program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)); }
  catch(e){console.error('[KEEMZ WebGL2]',e);return;}

  const COUNT=112000;
  const polygon=[[.445,.12],[.505,.12],[.548,.17],[.565,.26],[.60,.32],[.65,.37],[.67,.48],[.66,.66],[.63,.78],[.61,.99],[.39,.99],[.38,.78],[.35,.66],[.34,.48],[.38,.37],[.42,.32],[.44,.25]];
  const inside=(x,y)=>{let c=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if(((a[1]>y)!==(b[1]>y))&&(x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]))c=!c;}return c;};
  const image=new Image(); image.src='/assets/img/keemz-hero.webp';
  image.onload=()=>{
    try {
      const sample=document.createElement('canvas');sample.width=image.naturalWidth;sample.height=image.naturalHeight;
      const ctx=sample.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,sample.width,sample.height).data;
      const positions=new Float32Array(COUNT*3),seeds=new Float32Array(COUNT),colors=new Float32Array(COUNT*3);
      let seed=0x4b45454d;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
      let made=0,attempts=0;const maxAttempts=COUNT*45;
      while(made<COUNT&&attempts++<maxAttempts){
        const u=.32+rand()*.36,v=.10+rand()*.90;if(!inside(u,v))continue;
        const ix=Math.min(sample.width-1,Math.floor(u*sample.width)),iy=Math.min(sample.height-1,Math.floor(v*sample.height)),k=(iy*sample.width+ix)*4;
        const red=pixels[k]/255,green=pixels[k+1]/255,blue=pixels[k+2]/255;
        const lum=.2126*red+.7152*green+.0722*blue;
        if(rand()>(.48+lum*.52))continue;
        const x=(u-.5)*3.25,y=(.57-v)*2.65;
        const depth=(lum-.32)*.54+(rand()-.5)*.035;
        positions.set([x,y,depth],made*3);seeds[made]=rand();
        const shade=Math.min(.98,.38+lum*.66);const glint=rand()>.994?1:shade;
        colors.set([glint,glint,glint],made*3);made++;
      }
      if(made<COUNT)console.warn('[KEEMZ] point sample count',made);
      const vao=gl.createVertexArray();gl.bindVertexArray(vao);
      function attribute(name,data,size){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
      attribute('aPosition',positions,3);attribute('aSeed',seeds,1);attribute('aColor',colors,3);gl.bindVertexArray(null);
      const loc={time:gl.getUniformLocation(program,'uTime'),pixel:gl.getUniformLocation(program,'uPixelRatio'),aspect:gl.getUniformLocation(program,'uAspect'),pointer:gl.getUniformLocation(program,'uPointer'),click:gl.getUniformLocation(program,'uClick'),clickTime:gl.getUniformLocation(program,'uClickTime')};
      const pointer=[0,0],target=[0,0],click=[0,0];let clickTime=-10,start=performance.now(),raf=0,visible=true;
      const reduced=matchMedia('(prefers-reduced-motion: reduce)');
      function resize(){const dpr=Math.min(devicePixelRatio||1,1.6);canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr);gl.viewport(0,0,canvas.width,canvas.height);}
      function move(e){target[0]=(e.clientX/innerWidth-.5)*2;target[1]=-(e.clientY/innerHeight-.5)*2;}
      function hit(e){move(e);click[0]=target[0];click[1]=target[1];clickTime=(performance.now()-start)/1000;}
      window.addEventListener('pointermove',move,{passive:true});window.addEventListener('pointerdown',hit,{passive:true});window.addEventListener('resize',resize,{passive:true});
      document.addEventListener('visibilitychange',()=>{visible=!document.hidden;if(visible&&!reduced.matches)loop();else cancelAnimationFrame(raf);});
      function draw(){const t=(performance.now()-start)/1000;pointer[0]+=(target[0]-pointer[0])*.075;pointer[1]+=(target[1]-pointer[1])*.075;gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.useProgram(program);gl.bindVertexArray(vao);gl.uniform1f(loc.time,t);gl.uniform1f(loc.pixel,Math.min(devicePixelRatio||1,1.6));gl.uniform1f(loc.aspect,Math.max(.65,Math.min(1.8,innerWidth/innerHeight)));gl.uniform2f(loc.pointer,pointer[0],pointer[1]);gl.uniform2f(loc.click,click[0],click[1]);gl.uniform1f(loc.clickTime,clickTime);gl.drawArrays(gl.POINTS,0,COUNT);gl.bindVertexArray(null);}
      function loop(){if(!visible||reduced.matches)return;draw();raf=requestAnimationFrame(loop);}
      resize();draw();if(!reduced.matches)loop();else reduced.addEventListener?.('change',()=>{if(!reduced.matches)loop();else cancelAnimationFrame(raf);});
      canvas.dataset.points=String(made);canvas.dataset.renderer='webgl2';canvas.dataset.source='keemz-original-photo';
    } catch(e){console.error('[KEEMZ portrait sample]',e);document.body.classList.add('webgl-unavailable');}
  };
  image.onerror=()=>{console.error('[KEEMZ] portrait image failed to load');document.body.classList.add('webgl-unavailable');};
})();
