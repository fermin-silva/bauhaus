/**
 * PosterMask 1.0 — dependency-free declarative SVG scene compiler.
 *
 * This file contains NO poster examples, UI, or sample data.
 * It can be used from any plain browser page via <script src="poster-framework.js">.
 * Global API: window.PosterMask.{compile,render,download,validate}
 *
 * SCENE FORMAT
 * {
 *   width: 360, height: 440,
 *   background: '#f2e8cf' | [{type:'rect',...}],
 *   regions: { A:{type:'rect',x:...,y:...,width:...,height:...}, ... },
 *   patterns: { dots:{type:'dots', spacing:16, radius:3}, ... },
 *   objects: [ // array is painter's order: first is back, last is front
 *     { id:'red', type:'circle', cx:...,cy:...,r:..., fill:'#c44',
 *       effects:[
 *         {region:'A',mode:'pattern',pattern:'dots',knockout:'none'|'below'},
 *         {region:'B',mode:'cutout'|'inside'|'ignore'},
 *         {region:'C',mode:'outline',color:'#fff',width:3}
 *       ] }
 *   ]
 * }
 *
 * Supported shapes: rect, circle, ellipse, polygon (points string), path (d),
 * text (x,y,text,fontSize,fontFamily,fontWeight,letterSpacing,rotate).
 * Supported effect modes:
 *   ignore  — no change; all ignore -> EXACT original geometry and fill
 *   cutout  — exclude region from the object's alpha
 *   inside  — restrict object's alpha to this region (multiple are AND)
 *   pattern — replace object's material in region with transparent SVG pattern
 *   fill    — replace object's material in region with solid color
 *   outline — add region boundary clipped to ORIGINAL object geometry
 *
 * Effects are local to objects by default. A pattern can optionally carry
 * knockout:'below': the area assigned to that pattern cuts through ALL lower
 * objects, revealing the scene background in transparent pattern gaps.
 *
 * RESOLUTION / PASS ORDER
 * 1. Normalize/validate scene and effects.
 * 2. Create all reusable clip paths, visibility masks and material masks.
 * 3. Propagate each knockout effect to objects below its source in z-order.
 * 4. Render every object in normal SVG painter's order.
 *
 * Material rules use LAST ASSIGNMENT WINS for overlapping regions.
 * Pattern gaps are truly transparent — NEVER painted with a background color.
 * Region intersections are always restricted to the object's original shape.
 *
 * Caveats: this is a visual/compositing system, not a Boolean path engine.
 * A knockout affects whole lower objects but not the base background.
 * Text layout depends on the available browser fonts.
 */
(function (root) {
  'use strict';

  const MODES = new Set(['ignore','cutout','inside','pattern','fill','outline']);
  const SHAPES = new Set(['rect','circle','ellipse','polygon','path','text']);
  const uid = () => 'pm' + Math.random().toString(36).slice(2,10);
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const num = (v, fallback=0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const attr = (k,v) => v == null ? '' : ` ${k}="${esc(v)}"`;
  const tag = (name, attrs={}, inner=null) => '<'+name+Object.entries(attrs).map(([k,v])=>attr(k,v)).join('')+(inner===null? '/>': '>'+inner+'</'+name+'>');

  function geometry(item, overrideFill) {
    const common = { fill:overrideFill == null ? (item.fill || 'none') : overrideFill };
    if(item.opacity != null) common.opacity = item.opacity;
    if(item.stroke != null) common.stroke = item.stroke;
    if(item.strokeWidth != null) common['stroke-width'] = item.strokeWidth;
    let out;
    switch(item.type) {
      case 'rect': out=tag('rect',{...common,x:num(item.x),y:num(item.y),width:num(item.width),height:num(item.height),rx:item.rx});break;
      case 'circle':out=tag('circle',{...common,cx:num(item.cx),cy:num(item.cy),r:num(item.r)});break;
      case 'ellipse':out=tag('ellipse',{...common,cx:num(item.cx),cy:num(item.cy),rx:num(item.rx),ry:num(item.ry)});break;
      case 'polygon':out=tag('polygon',{...common,points:item.points});break;
      case 'path':out=tag('path',{...common,d:item.d});break;
      case 'text':out=tag('text',{...common,x:num(item.x),y:num(item.y),'font-size':item.fontSize||48,'font-family':item.fontFamily||'Arial, sans-serif','font-weight':item.fontWeight||800,'letter-spacing':item.letterSpacing,'text-anchor':item.anchor,transform:item.rotate?`rotate(${num(item.rotate)} ${num(item.x)} ${num(item.y)})`:null},esc(item.text||''));break;
    }
    return out;
  }

  function patternSVG(id,p,color) {
    const spacing=Math.max(3,num(p.spacing,18));
    const stroke=num(p.strokeWidth,2);
    const r=Math.max(.5,num(p.radius,spacing*.20));
    const opts={id,patternUnits:'userSpaceOnUse',width:spacing,height:spacing};
    let body='';
    switch(p.type) {
      case 'dots':body=tag('circle',{cx:spacing/2,cy:spacing/2,r,fill:color});break;
      case 'grid':body=tag('path',{d:`M 0 0 H ${spacing} M 0 0 V ${spacing}`,stroke:color,'stroke-width':stroke,fill:'none'});break;
      case 'stripes':body=tag('path',{d:`M ${-spacing} ${spacing} L ${spacing} ${-spacing} M 0 ${spacing*2} L ${spacing*2} 0`,stroke:color,'stroke-width':stroke*1.7,fill:'none'});break;
      case 'horizontal':body=tag('path',{d:`M 0 ${spacing/2} H ${spacing}`,stroke:color,'stroke-width':stroke,fill:'none'});break;
      case 'checker':body=tag('path',{d:`M 0 0 h ${spacing/2} v ${spacing/2} h ${spacing/2} v ${spacing/2} h ${-spacing/2} v ${-spacing/2} h ${-spacing/2} Z`,fill:color});break;
      case 'rings':body=tag('circle',{cx:spacing/2,cy:spacing/2,r:Math.max(1,spacing*.35),fill:'none',stroke:color,'stroke-width':stroke});break;
      default:throw new Error('Unknown pattern type: '+p.type);
    }
    return tag('pattern',opts,body);
  }

  function normalize(scene) {
    if(!scene || !Array.isArray(scene.objects)) throw new Error('scene.objects must be an array');
    const regionMap=scene.regions||{};
    const ids=new Set();
    return scene.objects.map((o,i)=>{
      if(!o.id || ids.has(o.id)) throw new Error('Object ids must be present and unique');
      ids.add(o.id);
      if(!SHAPES.has(o.type)) throw new Error('Unsupported shape type: '+o.type);
      const effects=(o.effects||[]).filter(e=>e && e.mode!=='ignore').map(e=>{
        if(!MODES.has(e.mode)) throw new Error(`Unsupported effect mode: ${e.mode}`);
        if(!regionMap[e.region]) throw new Error(`Unknown region: ${e.region}`);
        if(e.mode==='pattern' && !scene.patterns?.[e.pattern]) throw new Error(`Unknown pattern: ${e.pattern}`);
        return {...e};
      });
      return {...o, effects, index:i};
    });
  }

  /** Makes a clip of any region/shape, for use in masks and nested clips. */
  function compile(scene) {
    const objects=normalize(scene);
    const w=num(scene.width,360),h=num(scene.height,440);
    const prefix=uid();
    const regions=scene.regions||{};
    const patterns=scene.patterns||{};
    const defs=[];
    const output=[];
    const regId=n=>`${prefix}-region-${n}`;
    const shapeId=o=>`${prefix}-shape-${o.id}`;
    const visId=o=>`${prefix}-vis-${o.id}`;
    const matId=o=>`${prefix}-mat-${o.id}`;
    const passId=(o,i)=>`${prefix}-pass-${o.id}-${i}`;
    const knockoutId=o=>`${prefix}-knock-${o.id}`;
    const patId=(o,p)=>`${prefix}-pattern-${o.id}-${p}`;
    const clip=(id,inner)=>tag('g',{'clip-path':`url(#${id})`},inner);
    const mask=(id,inner)=>tag('g',{mask:`url(#${id})`},inner);
    const rect=(fill)=>tag('rect',{x:0,y:0,width:w,height:h,fill});

    Object.entries(regions).forEach(([k,r])=>{
      if(!SHAPES.has(r.type)) throw new Error('Invalid region type: '+r.type);
      defs.push(tag('clipPath',{id:regId(k),clipPathUnits:'userSpaceOnUse'},geometry(r,'white')));
    });

    // Original shapes exist as reusable clip paths. Every material pass is
    // clipped by the shape — a mask can never turn a circle into a rectangle.
    objects.forEach(o=>defs.push(tag('clipPath',{id:shapeId(o),clipPathUnits:'userSpaceOnUse'},geometry(o,'white'))));

    objects.forEach(o=>{
      const inside=o.effects.filter(e=>e.mode==='inside');
      const cutouts=o.effects.filter(e=>e.mode==='cutout');
      const materials=o.effects.map((e,i)=>({...e,index:i})).filter(e=>e.mode==='pattern'||e.mode==='fill');
      // Visibility: intersection of all 'inside' regions, minus every cutout.
      let permitted=rect('white');
      if(inside.length) {
        permitted=rect('white');
        for(const e of inside) permitted=clip(regId(e.region),permitted);
      }
      const visibility=rect('black')+permitted+cutouts.map(e=>clip(regId(e.region),rect('black'))).join('');
      defs.push(tag('mask',{id:visId(o),maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:0,y:0,width:w,height:h},visibility));

      // Remove ALL assigned material areas from base. The gaps in patterned
      // fills are thereby actually transparent rather than exposing base fill.
      let baseMask=rect('white');
      for(const e of materials) baseMask+=clip(regId(e.region),rect('black'));
      defs.push(tag('mask',{id:matId(o),maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:0,y:0,width:w,height:h},baseMask));

      // Later replacement materials win in their region, including the empty
      // cells of a pattern (rather than revealing an earlier material).
      for(const e of materials) {
        let body=rect('white');
        for(const later of materials.filter(m=>m.index>e.index)) body+=clip(regId(later.region),rect('black'));
        defs.push(tag('mask',{id:passId(o,e.index),maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:0,y:0,width:w,height:h},body));
      }
      for(const e of materials.filter(e=>e.mode==='pattern')) {
        const p=patterns[e.pattern];
        const id=patId(o,e.pattern)+'-'+e.index;
        defs.push(patternSVG(id,p,e.color||o.fill||'#111'));
      }
      o._materials=materials;
    });

    // GLOBAL PASS: discover source pattern effects with knockout=below, then
    // propagate their *actual affected areas* to all lower objects.
    // Each area includes source shape, source visibility and material priority.
    objects.forEach((lower,lowerIndex)=>{
      let cutouts='';
      objects.slice(lowerIndex+1).forEach(upper=>{
        upper._materials.forEach(e=>{
          if(e.mode!=='pattern'||e.knockout!=='below') return;
          const area=mask(visId(upper),mask(passId(upper,e.index),clip(shapeId(upper),clip(regId(e.region),rect('black')))));
          cutouts+=area;
        });
      });
      if(cutouts) defs.push(tag('mask',{id:knockoutId(lower),maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:0,y:0,width:w,height:h},rect('white')+cutouts));
      lower._knocked=!!cutouts;
    });

    const background=Array.isArray(scene.background)?scene.background.map(b=>geometry(b)).join(''):rect(typeof scene.background==='string'?scene.background:'#f2e8cf');
    output.push(background);

    objects.forEach(o=>{
      // Base and material passes are evaluated INSIDE ONE OBJECT group.
      // Normal painter's order applies ONLY between completed objects.
      let contents=mask(matId(o),geometry(o));
      for(const e of o._materials){
        const color=e.mode==='fill'?(e.color||o.fill||'#000'):`url(#${patId(o,e.pattern)}-${e.index})`;
        const material=clip(regId(e.region),rect(color));
        contents+=mask(passId(o,e.index),material);
      }
      contents=mask(visId(o),clip(shapeId(o),contents));
      // Outlines are separate decorations, clipped to ORIGINAL source shape.
      for(const e of o.effects.filter(e=>e.mode==='outline')) {
        const region=regions[e.region];
        contents+=clip(shapeId(o),geometry({...region,fill:'none',stroke:e.color||'#fff',strokeWidth:e.width||3}));
      }
      if(o._knocked) contents=mask(knockoutId(o),contents);
      output.push(tag('g',{'data-object':o.id},contents));
    });

    // The <defs> tag appears before scene artwork, and every ID is unique per
    // compiled instance so multiple interactive posters can share one document.
    return tag('svg',{
      xmlns:'http://www.w3.org/2000/svg',viewBox:`0 0 ${w} ${h}`,
      width:w,height:h,role:'img','aria-label':scene.label||'Vector poster',
      preserveAspectRatio:'xMidYMid meet'
    },tag('defs',{},defs.join(''))+output.join(''));
  }

  function render(scene, element) {
    if(!element) throw new Error('render(scene, element): missing mount element');
    const svg=compile(scene);
    element.innerHTML=svg;
    return element.querySelector('svg');
  }

  function download(scene, filename='poster.svg') {
    const xml=compile(scene);
    const blob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=filename;
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  root.PosterMask=Object.freeze({compile,render,download,validate:normalize,version:'1.0.0'});
})(window);
