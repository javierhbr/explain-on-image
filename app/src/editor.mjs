import { textFont,textLines,textLineHeight,textBoxHeight,cleanText,MAX_TEXT,defaults,defaultStyle,SCALES,cleanSignature,clone,clamp,layout,imagePoint,normalRect,nextNumber,annotationBounds,hitAnnotation,moveAnnotation,History,cleanPreferences } from "./core.mjs";
import { CompositionRenderer,renderSelection } from "./render.mjs";
import { FrameScheduler } from "./frame-scheduler.mjs";
import { packProject, unpackProject, cleanProject, PROJECT_FORMAT, PROJECT_MAX_BYTES } from "./project.mjs";
import { validateImageBlob, outputFits, LIMITS } from "./image-policy.mjs";
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const icons={collapse:"m6 6 6 6-6 6 M12 6l6 6-6 6",capture:"M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m8 0h4a1 1 0 0 0 1-1v-4M8 8h8v8H8z",image:"M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M3 16l6-6 5 5 3-3 4 4 M16 7h.01",paste:"M9 4H5v17h14V4h-4 M9 2h6v4H9z M8 11h8 M8 15h5",copy:"M8 8h12v13H8z M16 8V3H3v13h5",download:"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",cursor:"m5 3 14 10-7 1-3 7z",arrow:"M4 20 20 4 M9 4h11v11",rectangle:"M3 5h18v14H3z",text:"M4 4h16 M12 4v17 M8 21h8",lock:"M5 10h14v11H5z M8 10V6a4 4 0 0 1 8 0v4 M12 14v3",blur:"M4 5h2m4 0h2m4 0h2M6 10h2m4 0h2m4 0h2M4 15h2m4 0h2m4 0h2M6 20h2m4 0h2m4 0h2",undo:"M8 4 3 9l5 5 M3 9h11a6 6 0 0 1 0 12",redo:"m16 4 5 5-5 5 M21 9H10a6 6 0 0 0 0 12",sliders:"M4 7h16M4 17h16 M8 4v6 M16 14v6",spark:"m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z",fit:"M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",trash:"M3 6h18 M8 6V3h8v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7",check:"m4 12 5 5L20 6",folder:"M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z",project:"M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M8 3v5h7V3 M8 21v-6h8v6",toFront:"M5 3h14 M12 21V7 M7 12l5-5 5 5",forward:"M12 19V5 M7 10l5-5 5 5",backward:"M12 5v14 M7 14l5 5 5-5",toBack:"M5 21h14 M12 3v14 M7 12l5 5 5-5",canvas:"M2 8V4 M22 8V4 M22 6H2 M6 15v-3 M10 15v-3 M14 15v-3 M18 15v-3 M4 12h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z"};
for(const i of $$("[data-icon]"))i.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[i.dataset.icon]||icons.rectangle}"/></svg>`;
const canvas=$("#composition"),interaction=$("#interaction"),stage=$("#stage"),viewport=$("#viewport"),textEditor=$("#canvas-text-editor");
let image=null,annotations=[],finish={...defaults},style={...defaultStyle},history=new History({annotations,finish,style});
let imageLayers=new Map(),canvasSize=null,base=null,savedState=null,leaving=false;
let tool="select",selected=null,drag=null,zoom=1,fitMode=true,composition=null,prefsTimer,toastTimer,textPoint=null,textEditing=null,busy=false;
const renderer=new CompositionRenderer();
// Open documents. The module variables above hold the live state of the active tab; saveTab/loadTab swap them.
let tabs=[],active=null;const MAX_TABS=8;
let previewDirty=false;
const frame=new FrameScheduler(paintPreview);
const hints={select:"Drag to move images and annotations · Use the corners to resize · Delete to remove",number:"Click to place the next number.",arrow:"Drag from the start to the tip of the arrow.",rectangle:"Drag to frame an element.",text:"Click to write · Double-click a text to edit it.",redact:"Cover the whole value with an opaque rectangle. It is flattened on export.",blur:"Visual effect. To protect sensitive data, use “Redact”."};
// Undo covers the active tab's annotations and canvas, plus the Finish panel (finish and style are shared by all tabs).
// The first image is not an annotation (it is not counted or deleted), but it is selected, moved and resized like one.
function find(id){return id&&id===base?.id?base:annotations.find(a=>a.id===id);}
function state(){return {annotations,canvasSize,base,finish,style};}
// A tab is unsaved until it is saved or copied; files opened from disk start clean.
const stateKey=()=>JSON.stringify({annotations,canvasSize,base});
function hasUnsavedWork(){saveTab();return tabs.some(t=>t.savedState!==JSON.stringify({annotations:t.annotations,canvasSize:t.canvasSize,base:t.base}));}
function restore(s){annotations=s.annotations;if(s.canvasSize)canvasSize=s.canvasSize;if(s.base)base=s.base;if(s.finish)finish=s.finish;if(s.style)style=s.style;renderer.setSize(canvasSize);renderer.setBase(base);selected=null;drag=null;persist();sync();render();}
function persist(){clearTimeout(prefsTimer);prefsTimer=setTimeout(()=>window.desktop.savePreferences({finish,style}).then(r=>{if(r?.error)toast("Could not save preferences.",true);}),180);}
function commit(){history.push(state());persist();sync();}
function toast(message,error=false){clearTimeout(toastTimer);const el=$("#toast");el.textContent=message;el.classList.toggle("error",error);el.hidden=false;toastTimer=setTimeout(()=>el.hidden=true,error?6500:3200);}
function valid(result){if(result?.error){toast(result.error,true);return false;}return !!result;}
function sync(){
  $("#undo").disabled=!history.canUndo;$("#redo").disabled=!history.canRedo;
  $("#save").disabled=!image||busy;$("#save-project").disabled=!image||busy;$("#copy").disabled=!image||busy;$("#delete").disabled=!selected;
  const picked=find(selected),isImage=picked?.type==="image";$("#selection").hidden=!picked;$("#image-style").hidden=!isImage;
  $("#selection-kind").textContent=picked?(picked===base?"First image":{image:"Image",arrow:"Arrow",number:"Number",rectangle:"Rectangle",text:"Text",redact:"Redaction",blur:"Blur"}[picked.type]):"";
  if(isImage){$("#image-radius").value=picked.radius||0;$("#image-radius-value").textContent=(picked.radius||0)+" px";$("#image-shadow").checked=!!picked.shadow;$("#image-border").checked=!!picked.border;}
 for(const b of $$("[data-arrange]"))b.disabled=!canArrange(b.dataset.arrange);
  $("#count").textContent=`${annotations.length} ${annotations.length===1?"annotation":"annotations"}`;
  for(const button of $$("[data-tool]")){button.classList.toggle("active",button.dataset.tool===tool);button.setAttribute("aria-pressed",button.dataset.tool===tool);}
  for(const button of $$("[data-background]")){button.classList.toggle("active",button.dataset.background===finish.background);button.setAttribute("aria-pressed",button.dataset.background===finish.background);}
  $(".background-custom").classList.toggle("active",finish.background==="custom");$("#background-color").value=finish.backgroundColor;$("#background-swatch").style.background=finish.backgroundColor;$("#scale").value=String(finish.scale);
  $("#migue").classList.toggle("active",!!migueActive());$("#migue small").textContent=migueActive()?"Applied · Click to undo":"Orange. Blue. So you.";
  for(const key of ["margin","radius"]){$("#"+key).value=finish[key];$("#"+key+"-value").textContent=finish[key]+" px";}
  $("#shadow").checked=finish.shadow;$("#signature").checked=finish.signature;if(document.activeElement!==$("#signature-text"))$("#signature-text").value=finish.signatureText;
  $("#canvas-size").disabled=!image||busy;
  $("#ratio-auto").classList.toggle("active",finish.ratio==="auto");$("#ratio-wide").classList.toggle("active",finish.ratio==="wide");
  const a=find(selected),color=a?.color||(tool==="redact"?"#111827":style.color);
  $("#color").value=color;$("#stroke").value=String(a?.width||style.width);
  const t=a?.type==="text"?a:style;$("#font").value=t.font||"system";$("#font-size").value=String(a?.type==="number"?nearestFontSize(a.size/NUMBER_SCALE):t.fontSize);
  const tb=(a?.type==="text"?a.background:style.textBackground)||"#101b2b";for(const b of $$("[data-text-bg]"))b.classList.toggle("active",b.dataset.textBg===tb);$(".text-bg-custom").classList.toggle("active",tb!=="none"&&!$$("[data-text-bg]").some(b=>b.dataset.textBg===tb));if(tb!=="none")$("#text-bg-color").value=tb;
  for(const b of $$("[data-color]"))b.classList.toggle("active",b.dataset.color===color);
  $("#edit-text").hidden=a?.type!=="text";
  $("#tool-hint").textContent=image?(tool==="number"?`Next number: ${nextNumber(annotations)} · Click on the image.`:hints[tool]):"Capture an area or open an image to get started.";
  interaction.style.cursor=toolCursor();
  $("#zoom-value").textContent=Math.round(zoom*100)+" %";
}
function requestPaint(preview=false){previewDirty ||= preview;frame.request();}
function computeZoom(){
  if(!composition)return;
  // Fit inside the viewport's padding (+2 px for sub-pixel rounding). If the fitted stage overflowed, a scrollbar
  // would appear, shrink the viewport, refit smaller, remove the scrollbar and refit again: an endless shake.
  if(fitMode){const cs=getComputedStyle(viewport),gapX=Math.max(80,parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight)+2),gapY=Math.max(80,parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom)+2);zoom=Math.min(1,(viewport.clientWidth-gapX)/composition.width,(viewport.clientHeight-gapY)/composition.height);}
  zoom=clamp(zoom,.03,4);
  const width=composition.width*zoom+"px",height=composition.height*zoom+"px";
  if(stage.style.width!==width)stage.style.width=width;
  if(stage.style.height!==height)stage.style.height=height;
  positionTextEditor();
  sync();requestPaint(true);
}
function camera(){
  const bounds=viewport.getBoundingClientRect(),stageBounds=stage.getBoundingClientRect();
  const width=viewport.clientWidth,height=viewport.clientHeight;
  const dpr=Math.min(devicePixelRatio||1,2,Math.sqrt((4*1024*1024)/Math.max(1,width*height)));
  return {width,height,dpr,left:stageBounds.left-bounds.left,top:stageBounds.top-bounds.top,scale:zoom};
}
function paintPreview(){
  if(!image||!composition)return;
  const view=camera();
  for(const c of [canvas,interaction]){c.style.width=view.width+"px";c.style.height=view.height+"px";}
  if(previewDirty){renderer.renderPreview(canvas,textEditing?annotations.filter(a=>a.id!==textEditing):annotations,finish,composition,view);previewDirty=false;}
  const width=Math.max(1,Math.ceil(view.width*view.dpr)),height=Math.max(1,Math.ceil(view.height*view.dpr));
  if(interaction.width!==width)interaction.width=width;
  if(interaction.height!==height)interaction.height=height;
  const ctx=interaction.getContext("2d");ctx.clearRect(0,0,width,height);
  ctx.save();ctx.scale(view.dpr,view.dpr);ctx.translate(view.left,view.top);ctx.scale(zoom,zoom);
  renderSelection(ctx,find(selected),zoom,composition);ctx.restore();
}
function drawSelection(){requestPaint();}
function render(){
  if(!image){sync();return;}
  renderer.setBase(base);// the first image is moved and resized in place
  const next=layout(canvasSize.width,canvasSize.height,finish);
  if(!composition||JSON.stringify(next)!==JSON.stringify(composition)){
    composition=next;$("#dimensions").textContent=composition.outputWidth+" × "+composition.outputHeight+" px";computeZoom();
  }
  requestPaint(true);
}
function undo(){if(history.canUndo)restore(history.undo());}
function redo(){if(history.canRedo)restore(history.redo());}
function setTool(value){tool=value;if(value!=="select")selected=null;sync();drawSelection();}
function deleteSelected(){if(!selected)return;if(selected==="base"){toast("The first image can't be deleted. Close the tab instead.");return;}const below=stack(true).indexOf(find(selected));if(base&&below>=0&&below<base.z)base.z--;annotations=annotations.filter(a=>a.id!==selected);selected=null;commit();render();}
function setZoom(value){fitMode=false;zoom=clamp(value,.03,4);computeZoom();drawSelection();}
function changeFinish(patch,record=true){const old=finish;finish={...finish,...patch};if(image){const l=layout(canvasSize.width,canvasSize.height,finish);if(!outputFits(l.outputWidth,l.outputHeight,finish.scale)){toast(finish.scale>1?"Exports above 100 % are limited to 40 megapixels. Choose a smaller size.":"This format exceeds 80 megapixels. Use the automatic format, a smaller size or a smaller image.",true);finish=old;sync();return false;}}render();if(record)commit();return true;}
async function confirmClose(){const d=$("#close-tab-dialog");d.showModal();return new Promise(resolve=>{const end=value=>{d.close();resolve(value);};$("#close-tab-ok").onclick=()=>end(true);$("#close-tab-cancel").onclick=()=>end(false);d.oncancel=()=>resolve(false);});}
function saveTab(){finishTextEditor();if(active)Object.assign(active,{image,canvasSize,base,savedState,annotations,imageLayers,history,selected,zoom,fitMode,composition,migueBackup});}
function loadTab(tab){active=tab;({image,canvasSize,base,savedState,annotations,imageLayers,history,selected,zoom,fitMode,migueBackup}=tab||{image:null,canvasSize:null,base:null,savedState:null,annotations:[],imageLayers:new Map(),history:new History({annotations:[]}),selected:null,zoom:1,fitMode:true,migueBackup:null});composition=null;drag=null;textEditing=null;textPoint=null;textEditor.hidden=true;renderer.setImage(image);renderer.setLayers(imageLayers);renderer.setSize(canvasSize);renderer.setBase(base);if(image&&fitFinish(canvasSize))setTimeout(()=>toast("Format and size adjusted to keep this image within the export limit."));}
// The shared finish may have been set on another tab, so recheck it against this image.
function fitFinish(img){const fits=f=>{const l=layout(img.width,img.height,f);return outputFits(l.outputWidth,l.outputHeight,f.scale);},before=finish;if(!fits(finish))finish={...finish,ratio:"auto"};for(let i=SCALES.indexOf(finish.scale);i>0&&!fits(finish);i--)finish={...finish,scale:SCALES[i-1]};return finish!==before;}
function showDocument(){const has=!!image;$("#empty").hidden=has;stage.hidden=!has;canvas.hidden=!has;interaction.hidden=!has;$("#saved").hidden=true;$("#document-name").textContent=active?.name||"Your next tutorial starts here";if(!has)$("#dimensions").textContent="No image";renderTabs();render();}
function renderTabs(){
  $("#tabs").hidden=!tabs.length;$("#document-label").hidden=!!tabs.length;
  $("#tabs").replaceChildren(...tabs.map(t=>{const el=document.createElement("div"),b=document.createElement("button"),x=document.createElement("button");el.className="tab";el.setAttribute("role","presentation");el.classList.toggle("active",t===active);b.setAttribute("role","tab");b.setAttribute("aria-selected",t===active);b.textContent=b.title=t.name;b.onclick=()=>activate(t);x.className="tab-close";x.textContent="×";x.title="Close tab";x.setAttribute("aria-label","Close tab");x.onclick=()=>closeTab(t);el.append(b,x);return el;}));
}
function activate(tab){if(!tab||tab===active||busy)return;finishDrag();saveTab();loadTab(tab);showDocument();}
function cycleTab(step){if(tabs.length>1)activate(tabs[(tabs.indexOf(active)+step+tabs.length)%tabs.length]);}
async function closeTab(tab){
  if(busy)return;if(tab===active){finishTextEditor();finishDrag();}
  if((tab===active?annotations:tab.annotations).length&&!await confirmClose())return;
  const i=tabs.indexOf(tab);if(i<0)return;tabs.splice(i,1);
  if(tab===active){active=null;loadTab(tabs[Math.min(i,tabs.length-1)]||null);showDocument();}else renderTabs();
  tab.image.close?.();
  for(const bitmap of tab.imageLayers.values())bitmap.close?.();
}
async function decodeImage(result){
  if(!(result.bytes instanceof Uint8Array))throw Error("The image does not contain valid data.");
  const blob=new Blob([result.bytes],{type:result.mime||"application/octet-stream"});
  const info=await validateImageBlob(blob);
  const bitmap=await createImageBitmap(blob);
  if(bitmap.width*bitmap.height>LIMITS.maxInputPixels||Math.max(bitmap.width,bitmap.height)>LIMITS.maxInputSide){bitmap.close();throw Error("The image exceeds the 28 MP or 12,000 pixels per side limit.");}
  encoded.set(bitmap,{bytes:result.bytes,mime:info.mime});
  return bitmap;
}
// Original file bytes of each decoded image, so a project stores images exactly as added (no re-encoding).
const encoded=new WeakMap();
async function saveProject(){
  if(!image||busy)return;finishTextEditor();finishDrag();busy=true;sync();
  try{
    const sources=new Map([["base",encoded.get(image)]]);
    for(const a of annotations)if(a.type==="image"&&imageLayers.get(a.id))sources.set(a.id,encoded.get(imageLayers.get(a.id)));
    if([...sources.values()].some(v=>!v))throw Error("An image in this canvas is missing its data.");
    const bytes=packProject({app:"ExplainOnImage",format:PROJECT_FORMAT,canvasSize,base,annotations,finish,style},sources);
    if(bytes.length>PROJECT_MAX_BYTES)throw Error("The project exceeds 400 MB. Remove or shrink some images.");
    const result=await window.desktop.saveProject(bytes,active.name);if(!valid(result))return;
    savedState=stateKey();active.name=result.name.replace(/\.eoi$/i,"");$("#document-name").textContent=active.name;renderTabs();
    toast("Project saved · "+result.name);
  }catch(e){toast("Could not save the project: "+e.message,true);}finally{busy=false;sync();}
}
// Opens a project as a new tab. Everything from the file is validated before use.
export async function openProject(bytes,name="Project"){
  if(tabs.length>=MAX_TABS){toast("Close a tab to open another project (8 max).",true);return;}
  const bitmaps=new Map();
  try{
    const {doc,images}=unpackProject(bytes),p=cleanProject(doc,new Set(images.keys()));
    for(const [key,source] of images)if(key==="base"||p.annotations.some(a=>a.type==="image"&&a.id===key))bitmaps.set(key,await decodeImage(source));
    finishDrag();saveTab();
    const tab={id:crypto.randomUUID(),name:String(name).replace(/\.eoi$/i,"")||"Project",image:bitmaps.get("base"),canvasSize:p.canvasSize,base:p.base,annotations:p.annotations,imageLayers:new Map([...bitmaps].filter(([k])=>k!=="base")),history:null,selected:null,zoom:1,fitMode:true,composition:null,migueBackup:null};
    finish=p.finish;style=p.style;persist();
    tabs.push(tab);loadTab(tab);tool="select";history=new History(state());savedState=stateKey();showDocument();
  }catch(e){for(const b of bitmaps.values())b.close();toast("Could not open the project: "+e.message,true);}
}
async function chooseProject(){const r=await window.desktop.openProject();if(valid(r))await openProject(r.bytes,r.name);}
async function addImageLayer(bitmap,position){
  if(annotations.filter(a=>a.type==="image").length>=32){bitmap.close();toast("This canvas supports up to 32 added images.",true);return;}
  const scale=Math.min(1,canvasSize.width*.65/bitmap.width,canvasSize.height*.65/bitmap.height);
  const w=Math.max(1,Math.round(bitmap.width*scale)),h=Math.max(1,Math.round(bitmap.height*scale));
  const count=annotations.filter(a=>a.type==="image").length;
  const x=position?position.x-w/2:(canvasSize.width-w)/2+count*24;
  const y=position?position.y-h/2:(canvasSize.height-h)/2+count*24;
  const layer={id:crypto.randomUUID(),type:"image",x:clamp(x,0,canvasSize.width-w),y:clamp(y,0,canvasSize.height-h),w,h,radius:8,shadow:true,border:false};
  imageLayers.set(layer.id,bitmap);annotations.push(layer);selected=layer.id;tool="select";commit();render();
}
export async function loadImage(result,{asNewTab=false,position=null,fromFile=false}={}){
  if(!valid(result))return;
  if((!image||asNewTab)&&tabs.length>=MAX_TABS){toast("Close a tab to open another image (8 max).",true);return;}
  let next;
  try {
    next=await decodeImage(result);
  }catch(e){toast(e.message||"Could not open the image.",true);return;}
  finishDrag();
  if(image&&!asNewTab){await addImageLayer(next,position);return;}
  saveTab();const tab={id:crypto.randomUUID(),name:result.name||"Untitled image",image:next,canvasSize:{width:next.width,height:next.height},base:{id:"base",type:"image",x:0,y:0,w:next.width,h:next.height,z:0,radius:0,shadow:false,border:false},annotations:[],imageLayers:new Map(),history:null,selected:null,zoom:1,fitMode:true,composition:null,migueBackup:null};
  tabs.push(tab);loadTab(tab);tool="select";
  history=new History(state());savedState=fromFile?stateKey():null;showDocument();
}
async function capture(){
  const displays=await window.desktop.displays();if(!valid(displays))return;
  let id=displays[0]?.id;if(!id){toast("No screens available.",true);return;}
  if(displays.length>1){
    const d=$("#monitor-dialog"),list=$("#monitors");list.replaceChildren();d.showModal();
    id=await new Promise(resolve=>{for(const item of displays){const b=document.createElement("button");b.textContent=`${item.label}${item.primary?" · Primary":""}     ${item.width} × ${item.height} px`;b.onclick=()=>{d.close();resolve(item.id);};list.append(b);}$("#cancel-monitor").onclick=()=>{d.close();resolve(null);};d.oncancel=()=>resolve(null);});
  }
  if(!id)return;
  const result=await window.desktop.capture(id);if(result)await loadImage(result,{asNewTab:true});
}
for(const button of $$("[data-action]"))button.addEventListener("click",async()=>{
  if(busy)return;busy=true;sync();try{const action=button.dataset.action;if(action==="capture")await capture();if(action==="open"){const r=await window.desktop.openImage();for(const item of Array.isArray(r)?r:[r])await loadImage(item,{fromFile:true});}if(action==="paste")await pasteIntoCanvas();if(action==="open-project")await chooseProject();}catch(e){toast("Could not open the image: "+e.message,true);}finally{busy=false;sync();}
});
async function pasteIntoCanvas(files=[]){
  if(files.length){for(const file of files)await loadImage({bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type,name:file.name});}
  else await loadImage(await window.desktop.pasteImage());
}
// Copy/paste of annotations. The copy lives in memory; the clipboard carries a token (plus the text of a text
// element, so it also pastes into other apps). Copying something else later replaces the token, so it wins.
const ANNOTATION_MIME="application/x-explainonimage-annotation";
let copied=null;
const inField=()=>$("dialog[open]")||["INPUT","TEXTAREA","SELECT"].includes(document.activeElement?.tagName);
document.addEventListener("copy",event=>{
  if(inField())return;const a=annotations.find(a=>a.id===selected&&a.type!=="image");if(!a||!event.clipboardData)return;
  event.preventDefault();copied={token:crypto.randomUUID(),item:clone(a)};
  event.clipboardData.setData(ANNOTATION_MIME,copied.token);if(a.type==="text")event.clipboardData.setData("text/plain",a.text);
});
function pasteAnnotation(){
  const a=moveAnnotation(clone(copied.item),20,20);a.id=crypto.randomUUID();
  const b=annotationBounds(a);if(b.x+b.w>canvasSize.width||b.y+b.h>canvasSize.height)moveAnnotation(a,-40,-40);
  copied.item=clone(a);annotations.push(a);selected=a.id;setTool("select");commit();render();
}
function pasteText(raw){
  const text=cleanText(raw).split("\n").map(l=>l.trimEnd()).join("\n").trim();if(!text)return false;
  const a={id:crypto.randomUUID(),type:"text",x:canvasSize.width/2,y:canvasSize.height/2,text,fontSize:style.fontSize,font:style.font,color:style.color,width:style.width,background:style.textBackground};
  fitText(a);a.x=clamp(a.x-a.w/2,0,Math.max(0,canvasSize.width-a.w));a.y=clamp(a.y-a.h/2,0,Math.max(0,canvasSize.height-a.h));
  annotations.push(a);selected=a.id;setTool("select");commit();render();
  if(raw.length>MAX_TEXT)toast(`Text shortened to ${MAX_TEXT} characters.`);return true;
}
document.addEventListener("paste",async event=>{
  if(busy||inField())return;
  const data=event.clipboardData,types=[...data?.types||[]],hasImage=types.includes("Files")||types.some(t=>t.startsWith("image/"));
  if(image&&copied&&data?.getData(ANNOTATION_MIME)===copied.token){event.preventDefault();pasteAnnotation();return;}
  if(image&&!hasImage&&data?.getData("text/plain")?.trim()){event.preventDefault();pasteText(data.getData("text/plain"));return;}
  event.preventDefault();busy=true;sync();
  try{await pasteIntoCanvas([...event.clipboardData?.files||[]]);}
  catch(e){toast("Could not paste the image: "+e.message,true);}
  finally{busy=false;sync();}
});
document.addEventListener("dragover",event=>{if([...event.dataTransfer?.types||[]].includes("Files"))event.preventDefault();});
document.addEventListener("drop",async event=>{
  if(![...event.dataTransfer?.types||[]].includes("Files"))return;
  event.preventDefault();if(busy)return;
  const files=[...event.dataTransfer.files];
  if(!files.length)return;
  const position=image?point(event):null;
  busy=true;sync();
  try{for(const file of files){if(/\.eoi$/i.test(file.name)){if(file.size>PROJECT_MAX_BYTES)toast("The project exceeds 400 MB.",true);else await openProject(new Uint8Array(await file.arrayBuffer()),file.name);continue;}await loadImage({bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type,name:file.name},{position,fromFile:true});}}
  catch(e){toast("Could not add the image: "+e.message,true);}
  finally{busy=false;sync();}
});
for(const b of $$("[data-tool]"))b.onclick=()=>setTool(b.dataset.tool);
// Stacking order. Images (the first one included) always sit below annotations, and redactions always
// stay on top so nothing can cover them up; within each group the order can be changed.
function stack(images){
  const list=annotations.filter(a=>(a.type==="image")===images);
  if(images&&base)list.splice(Math.min(base.z||0,list.length),0,base);
  return list;
}
function canArrange(op){
  const a=find(selected);if(!a||a.type==="redact"||a.type==="blur")return false;
  const list=stack(a.type==="image"),i=list.indexOf(a);
  return ["front","forward"].includes(op)?i<list.length-1:i>0;
}
function arrange(op){
  if(!canArrange(op))return;
  const a=find(selected),images=a.type==="image",list=stack(images),i=list.indexOf(a);
  list.splice(i,1);list.splice({front:list.length,back:0,forward:i+1,backward:i-1}[op],0,a);
  if(images&&base){base.z=list.indexOf(base);list.splice(base.z,1);}
  // Refill this group's slots in the array; the other group keeps its slots.
  let k=0;annotations=annotations.map(item=>(item.type==="image")===images?list[k++]:item);
  commit();render();
}
for(const b of $$("[data-arrange]"))b.onclick=()=>arrange(b.dataset.arrange);
// Per-image style: applies only to the selected image.
function styleImage(patch,record=true){const a=find(selected);if(a?.type!=="image")return;Object.assign(a,patch);render();if(record)commit();else sync();}
$("#image-radius").oninput=e=>styleImage({radius:Number(e.target.value)},false);$("#image-radius").onchange=()=>commit();
$("#image-shadow").onchange=e=>styleImage({shadow:e.target.checked});$("#image-border").onchange=e=>styleImage({border:e.target.checked});
$("#undo").onclick=undo;$("#redo").onclick=redo;$("#delete").onclick=deleteSelected;
$("#zoom-in").onclick=()=>setZoom(zoom*1.25);$("#zoom-out").onclick=()=>setZoom(zoom/1.25);$("#zoom-value").onclick=()=>setZoom(1);$("#fit").onclick=()=>{fitMode=true;computeZoom();drawSelection();};
new ResizeObserver(()=>{computeZoom();drawSelection();}).observe(viewport);
viewport.addEventListener("scroll",()=>requestPaint(true));
// Asking to stay is answered by the main process (will-prevent-unload); resources are freed only once the page really goes.
window.addEventListener("beforeunload",event=>{if(!leaving&&hasUnsavedWork()){event.preventDefault();event.returnValue="";}});
window.addEventListener("pagehide",()=>{frame.dispose();renderer.dispose();for(const t of tabs){t.image.close?.();for(const bitmap of t.imageLayers.values())bitmap.close?.();}});
for(const key of ["margin","radius"]){$("#"+key).oninput=e=>changeFinish({[key]:Number(e.target.value)},false);$("#"+key).onchange=()=>commit();}
for(const key of ["shadow","signature"])$("#"+key).onchange=e=>changeFinish({[key]:e.target.checked});
$("#signature-text").oninput=e=>changeFinish({signatureText:cleanSignature(e.target.value)},false);$("#signature-text").onchange=()=>commit();
for(const b of $$("[data-background]"))b.onclick=()=>changeFinish({background:b.dataset.background});
$("#background-color").oninput=e=>changeFinish({background:"custom",backgroundColor:e.target.value},false);$("#background-color").onchange=()=>commit();
$("#scale").onchange=e=>{if(!changeFinish({scale:Number(e.target.value)}))e.target.value=String(finish.scale);};
// Grows or crops from the top-left; the first image stays at (0,0) and added images keep their positions.
function resizeCanvas(width,height){
  if(!image)return false;
  const w=Math.round(width),h=Math.round(height);
  const fail=message=>{toast(message,true);sync();return false;};
  if(!(w>=1&&h>=1))return fail("Canvas width and height must be at least 1 px.");
  if(Math.max(w,h)>LIMITS.maxInputSide||w*h>LIMITS.maxInputPixels)return fail("The canvas is limited to 12,000 px per side and 28 megapixels.");
  const l=layout(w,h,finish);if(!outputFits(l.outputWidth,l.outputHeight,finish.scale))return fail("This canvas exceeds the export limit with the current format and size.");
  canvasSize={width:w,height:h};renderer.setSize(canvasSize);commit();render();return true;
}
const canvasDialog=$("#canvas-dialog"),canvasInputs=[$("#canvas-width"),$("#canvas-height")];
// Highlights the preset that matches the typed size, so presets and custom values stay in step.
function markPreset(){for(const b of $$("[data-size]"))b.classList.toggle("active",b.dataset.size===canvasInputs.map(i=>i.value).join("x"));}
$("#canvas-size").onclick=()=>{if(!image||busy)return;finishDrag();canvasInputs[0].value=canvasSize.width;canvasInputs[1].value=canvasSize.height;markPreset();canvasDialog.showModal();};
for(const b of $$("[data-size]"))b.onclick=()=>{[canvasInputs[0].value,canvasInputs[1].value]=b.dataset.size.split("x");markPreset();};
for(const i of canvasInputs)i.oninput=markPreset;
$("#canvas-cancel").onclick=()=>canvasDialog.close();
$("#canvas-form").onsubmit=e=>{e.preventDefault();if(resizeCanvas(Number(canvasInputs[0].value),Number(canvasInputs[1].value)))canvasDialog.close();};
$("#ratio-auto").onclick=()=>changeFinish({ratio:"auto"});$("#ratio-wide").onclick=()=>changeFinish({ratio:"wide"});
const migue={margin:64,radius:16,shadow:true,background:"dark"};
let migueBackup=null;
function migueActive(){return migueBackup&&style.color==="#ff8a3d"&&Object.entries(migue).every(([k,v])=>finish[k]===v);}
$("#migue").onclick=()=>{
  if(migueActive()){const b=migueBackup;if(changeFinish(b.finish,false)===false)return;migueBackup=null;style={...style,color:b.color};for(const a of annotations)if(a.id in b.colors)a.color=b.colors[a.id];selected=null;commit();render();toast("Beautify undone");return;}
  const backup={finish:Object.fromEntries(Object.keys(migue).map(k=>[k,finish[k]])),color:style.color,colors:Object.fromEntries(annotations.filter(a=>["arrow","number"].includes(a.type)).map(a=>[a.id,a.color]))};
  if(changeFinish(migue,false)===false)return;migueBackup=backup;style={...style,color:"#ff8a3d"};for(const a of annotations)if(["arrow","number"].includes(a.type))a.color="#ff8a3d";selected=null;commit();render();toast("Beautify applied");};
function applyColor(color){const a=annotations.find(a=>a.id===selected&&a.type!=="image");if(a)a.color=color;else style.color=color;commit();render();}
for(const b of $$("[data-color]"))b.onclick=()=>applyColor(b.dataset.color);
$("#color").onchange=e=>applyColor(e.target.value);
function fitText(a){const ctx=canvas.getContext("2d");ctx.font=textFont(a);a.w=Math.min(canvasSize.width,Math.ceil(Math.max(...textLines(a).map(l=>ctx.measureText(l).width))+26));a.h=textBoxHeight(a);a.x=clamp(a.x,0,Math.max(0,canvasSize.width-a.w));a.y=clamp(a.y,0,Math.max(0,canvasSize.height-a.h));}
// Applies to the selected text, or to the next text when none is selected.
function applyText(patch){const a=annotations.find(a=>a.id===selected&&a.type==="text");if(a){Object.assign(a,patch);fitText(a);}else style={...style,...patch};commit();render();}
$("#font").onchange=e=>applyText({font:e.target.value});
// Text box background: style.textBackground for new text, "background" on the selected text.
function applyTextBackground(value){const a=annotations.find(a=>a.id===selected&&a.type==="text");if(a)a.background=value;style={...style,textBackground:value};commit();render();}
for(const b of $$("[data-text-bg]"))b.onclick=()=>applyTextBackground(b.dataset.textBg);$("#text-bg-color").onchange=e=>applyTextBackground(e.target.value);$("#font-size").onchange=e=>applyFontSize(Number(e.target.value));
$("#stroke").onchange=e=>{const width=Number(e.target.value),a=annotations.find(a=>a.id===selected&&a.type!=="image");if(a)a.width=width;style.width=width;commit();render();};
function positionTextEditor(){
  if(textEditor.hidden||!image||!composition)return;
  const a=annotations.find(item=>item.id===textEditing)||{...style,x:textPoint.x,y:textPoint.y};
  const ctx=canvas.getContext("2d");ctx.font=textFont(a);
  const w=Math.min(canvasSize.width,Math.max(Math.min(120,canvasSize.width),Math.ceil(Math.max(...textLines({text:textEditor.value||textEditor.placeholder}).map(l=>ctx.measureText(l).width))+26)));
  const lh=textLineHeight(a),h=textBoxHeight({fontSize:a.fontSize,text:textEditor.value}),x=clamp(a.x,0,Math.max(0,canvasSize.width-w)),y=clamp(a.y,0,Math.max(0,canvasSize.height-h));
  Object.assign(textEditor.style,{left:(composition.x+x)*zoom+"px",top:(composition.y+y)*zoom+"px",width:w*zoom+"px",height:h*zoom+"px",font:textFont({...a,fontSize:a.fontSize*zoom}),lineHeight:lh*zoom+"px",padding:(12+(a.fontSize-lh)/2)*zoom+"px "+12*zoom+"px 0",borderRadius:6*zoom+"px"});
  textEditor.style.color=a.color;
  const bg=a.background||a.textBackground||"#101b2b";textEditor.style.background=bg==="none"?"#ffffffcc":bg+"ee";
}
function finishTextEditor(save=true){
  if(textEditor.hidden)return;
  const text=cleanText(textEditor.value).split("\n").map(l=>l.trimEnd()).join("\n").trim(),existing=annotations.find(a=>a.id===textEditing),p=textPoint;
  textEditor.hidden=true;textEditing=null;textPoint=null;
  if(save&&text){
    if(existing&&existing.text!==text){existing.text=text;fitText(existing);commit();}
    else if(!existing&&p){const a={id:crypto.randomUUID(),type:"text",x:p.x,y:p.y,text,fontSize:style.fontSize,font:style.font,color:style.color,width:style.width,background:style.textBackground};fitText(a);annotations.push(a);selected=a.id;commit();}
  }
  render();
}
function editText(a=null,p=null){
  finishTextEditor();
  textEditing=a?.id||null;textPoint=p||{x:a.x,y:a.y};
  textEditor.value=a?.text||"";textEditor.placeholder="Type text · Enter to save · Shift+Enter for a new line";
  textEditor.hidden=false;positionTextEditor();textEditor.focus();
  if(a)textEditor.select();
  requestPaint(true);
}
textEditor.addEventListener("input",positionTextEditor);
textEditor.addEventListener("keydown",event=>{
  if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();finishTextEditor();interaction.focus();}
  else if(event.key==="Escape"){event.preventDefault();finishTextEditor(false);interaction.focus();}
  else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="s"){event.preventDefault();finishTextEditor();exportImage("save");}
});
textEditor.addEventListener("blur",()=>finishTextEditor());
$("#edit-text").onclick=()=>{const a=annotations.find(a=>a.id===selected);if(a?.type==="text")editText(a);};
function point(event){return imagePoint(event.clientX,event.clientY,stage.getBoundingClientRect(),composition);}
function inImage(p){return p.x>=0&&p.y>=0&&p.x<=canvasSize.width&&p.y<=canvasSize.height;}
function bounded(p){return {x:clamp(p.x,0,canvasSize.width),y:clamp(p.y,0,canvasSize.height)};}
function handleAt(a,p){
  const tolerance=10/zoom;
  if(a.type==="arrow"){if(Math.hypot(p.x-a.x,p.y-a.y)<tolerance)return "start";if(Math.hypot(p.x-a.x2,p.y-a.y2)<tolerance)return "end";return null;}
  if(a.type==="number"||a.type==="text")return null;
  const b=annotationBounds(a),corners=[["nw",b.x,b.y],["ne",b.x+b.w,b.y],["sw",b.x,b.y+b.h],["se",b.x+b.w,b.y+b.h]];
  return corners.find(([,x,y])=>Math.hypot(p.x-x,p.y-y)<tolerance)?.[0]||null;
}
// Existing annotations can be moved and resized with any tool. While drawing, area shapes are grabbed
// only by their edge so new annotations can still be placed inside them.
const areaTypes=["rectangle","redact","blur"],interiorTools=["select","rectangle","blur","number","text"];
// Redactions move only with Select, so drawing next to one can never uncover the data it hides.
const grabbable=a=>tool==="select"||!["redact","image"].includes(a.type);
function target(p){
  const a=find(selected),handle=a&&grabbable(a)?handleAt(a,p):null;
  if(handle)return {a,handle};
  const order=[...stack(true),...stack(false)].reverse();// top first: annotations above images
  for(const b of order){if(b===base?hitAnnotation(base,p,0)&&tool==="select":grabbable(b)&&hitAnnotation(b,p,6/zoom)&&(interiorTools.includes(tool)||!areaTypes.includes(b.type)||!hitAnnotation(b,p,-6/zoom)))return {a:b,handle:null};}
  return null;
}
function grab(p){
  const t=target(p);if(!t)return null;
  return t.handle?{kind:"resize",id:t.a.id,start:p,original:clone(t.a),handle:t.handle}:{kind:"move",id:t.a.id,start:p,original:clone(t.a)};
}
function toolCursor(){return tool==="select"?"default":tool==="text"?"text":"crosshair";}
// A number's circle scales with the font size (30 px font → 51 px circle, the original default).
const NUMBER_SCALE=1.7;
function nearestFontSize(fs){const options=[...$("#font-size").options].map(o=>Number(o.value));return options.reduce((best,v)=>Math.abs(v-fs)<Math.abs(best-fs)?v:best);}
function sizeNumber(a,fontSize){a.size=Math.min(Math.round(fontSize*NUMBER_SCALE),canvasSize.width,canvasSize.height);a.x=clamp(a.x,a.size/2,canvasSize.width-a.size/2);a.y=clamp(a.y,a.size/2,canvasSize.height-a.size/2);}
// Font size: resizes the selected number, or the selected text, or sets it for the next text/number.
function applyFontSize(fontSize){const a=annotations.find(a=>a.id===selected&&a.type==="number");if(!a)return applyText({fontSize});sizeNumber(a,fontSize);style={...style,fontSize};commit();render();}
function placeNumber(p){
  const size=Math.min(Math.round(style.fontSize*NUMBER_SCALE),canvasSize.width,canvasSize.height);
  const a={id:crypto.randomUUID(),type:"number",x:clamp(p.x,size/2,canvasSize.width-size/2),y:clamp(p.y,size/2,canvasSize.height-size/2),size,number:nextNumber(annotations),color:style.color};annotations.push(a);selected=a.id;commit();render();
}
// A click (no movement) on an annotation with Text or Number: edit the text, add text, or place a number inside a box.
function clickAt({p,a}){
  if(tool==="text"){if(a.type==="text")editText(a);else if(inImage(p))editText(null,p);}
  else if(tool==="number"&&areaTypes.includes(a.type)&&inImage(p))placeNumber(p);
}
interaction.addEventListener("pointerdown",event=>{
  if(!image||event.button!==0)return;const p=point(event);
  if(tool==="text"&&!target(p)){if(inImage(p)){event.preventDefault();editText(null,p);}return;}
  interaction.focus();interaction.setPointerCapture(event.pointerId);
  const grabbed=grab(p);
  // With Number and Text, a press that never moves is treated as a click (see clickAt).
  if(grabbed){if(tool==="number"||tool==="text")grabbed.click=p;selected=grabbed.id;drag=grabbed;sync();drawSelection();return;}
  if(tool==="select"){selected=null;sync();drawSelection();return;}
  if(!inImage(p))return;
  if(tool==="number"){placeNumber(p);return;}
  const a={id:crypto.randomUUID(),type:tool,x:p.x,y:p.y,w:0,h:0,width:style.width,color:tool==="redact"?"#111827":style.color};
  if(tool==="arrow"){a.x2=p.x;a.y2=p.y;}annotations.push(a);selected=a.id;drag={kind:"create",id:a.id,start:p};render();
});
function updateDrag(event){
  if(!drag||!image)return;const p=bounded(point(event)),a=find(drag.id);if(!a)return;
  if(drag.kind==="create"){if(a.type==="arrow"){a.x2=p.x;a.y2=p.y;}else Object.assign(a,normalRect(drag.start.x,drag.start.y,p.x,p.y));}
  if(drag.kind==="move"){
    const b=annotationBounds(drag.original),rx=[-b.x,canvasSize.width-b.x-b.w],ry=[-b.y,canvasSize.height-b.y-b.h],dx=clamp(p.x-drag.start.x,Math.min(...rx),Math.max(...rx)),dy=clamp(p.y-drag.start.y,Math.min(...ry),Math.max(...ry));
    Object.assign(a,moveAnnotation(clone(drag.original),dx,dy));
  }
  if(drag.kind==="resize"){
    const o=drag.original;
    if(a.type==="arrow"){if(drag.handle==="start"){a.x=p.x;a.y=p.y;}else{a.x2=p.x;a.y2=p.y;}}
    else if(a.type==="image"){
      const west=drag.handle.includes("w"),north=drag.handle.includes("n");
      const anchorX=west?o.x+o.w:o.x,anchorY=north?o.y+o.h:o.y,ratio=o.w/o.h;
      const wantedW=west?anchorX-p.x:p.x-anchorX,wantedH=north?anchorY-p.y:p.y-anchorY;
      const suggestedW=Math.abs(wantedW-o.w)>=Math.abs(wantedH-o.h)*ratio?wantedW:wantedH*ratio;
      const maxW=Math.max(1,Math.min(west?anchorX:canvasSize.width-anchorX,(north?anchorY:canvasSize.height-anchorY)*ratio));
      const w=clamp(suggestedW,Math.min(3,maxW),maxW),h=w/ratio;
      Object.assign(a,{x:west?anchorX-w:anchorX,y:north?anchorY-h:anchorY,w,h});
    }
    else{const oppositeX=drag.handle.includes("w")?o.x+o.w:o.x,oppositeY=drag.handle.includes("n")?o.y+o.h:o.y;Object.assign(a,normalRect(oppositeX,oppositeY,p.x,p.y));a.w=Math.max(3,a.w);a.h=Math.max(3,a.h);}
  }
  render();
}
interaction.addEventListener("pointermove",updateDrag);
interaction.addEventListener("pointermove",event=>{
  if(drag||!image)return;const t=target(point(event));
  const cursor=t?.handle?(["nw","se"].includes(t.handle)?"nwse-resize":["ne","sw"].includes(t.handle)?"nesw-resize":"grab"):t?"move":toolCursor();
  if(interaction.style.cursor!==cursor)interaction.style.cursor=cursor;
});
function finishDrag(event){if(!drag)return;if(event?.type==="pointerup")updateDrag(event);const a=find(drag.id);if(drag.kind==="create"&&a){const b=annotationBounds(a);if((a.type==="arrow"&&Math.hypot(a.x2-a.x,a.y2-a.y)<5)||(a.type!=="arrow"&&(b.w<3||b.h<3))){annotations=annotations.filter(item=>item.id!==a.id);selected=null;}}const clicked=event?.type==="pointerup"&&drag.click&&a&&JSON.stringify(a)===JSON.stringify(drag.original)?{p:drag.click,a}:null;drag=null;commit();render();if(clicked)clickAt(clicked);}
interaction.addEventListener("pointerup",finishDrag);interaction.addEventListener("lostpointercapture",finishDrag);
interaction.addEventListener("dblclick",event=>{const p=point(event),a=[...annotations].reverse().find(a=>a.type==="text"&&hitAnnotation(a,p));if(a){selected=a.id;editText(a);}});
async function exportImage(kind){
  if(!image||busy)return;finishDrag();busy=true;sync();try{
    let type="image/png";
    if(kind==="save"){const choice=await window.desktop.chooseSave();if(!valid(choice))return;if(choice.format==="jpeg")type="image/jpeg";}
    const blob=await renderer.exportImage(annotations,finish,type);
    const result=await window.desktop[kind](new Uint8Array(await blob.arrayBuffer()));if(!valid(result))return;
    savedState=stateKey();
    if(kind==="copy")toast("Full image copied to clipboard");else{$("#saved-name").textContent=result.name;$("#saved").hidden=false;}
  }catch(e){toast("Could not export: "+e.message,true);}finally{busy=false;sync();}
}
$("#save-project").onclick=saveProject;$("#copy").onclick=()=>exportImage("copy");$("#save").onclick=()=>exportImage("save");
async function runDoctor(){
  const list=$("#doctor-checks");list.replaceChildren();$("#doctor-rerun").disabled=true;$("#doctor-settings").hidden=true;$("#doctor-relaunch").hidden=true;
  const result=await window.desktop.doctor();$("#doctor-rerun").disabled=false;if(!valid(result))return;
  for(const check of result.checks){const li=document.createElement("li"),label=document.createElement("strong"),detail=document.createElement("small");li.className=check.status;label.textContent=check.label;detail.textContent=check.detail;li.append(label,detail);list.append(li);}
  const settings=result.checks.some(c=>c.action==="settings");$("#doctor-settings").hidden=!settings;$("#doctor-relaunch").hidden=!settings;
}
function collapseFinishing(collapsed){$(".finishing").classList.toggle("collapsed",collapsed);const b=$("#toggle-finishing");b.title=collapsed?"Expand panel":"Collapse panel";b.setAttribute("aria-expanded",!collapsed);localStorage.setItem("finishingCollapsed",collapsed?"1":"");}
$("#toggle-finishing").onclick=()=>collapseFinishing(!$(".finishing").classList.contains("collapsed"));
collapseFinishing(localStorage.getItem("finishingCollapsed")==="1");
$("#doctor").onclick=()=>{$("#doctor-dialog").showModal();runDoctor();};
$("#doctor-rerun").onclick=runDoctor;$("#doctor-close").onclick=()=>$("#doctor-dialog").close();
$("#doctor-settings").onclick=async()=>valid(await window.desktop.openPrivacySettings());$("#doctor-relaunch").onclick=async()=>{if(hasUnsavedWork()&&!confirm("Restart now? Annotations that are not saved or copied will be lost."))return;clearTimeout(prefsTimer);await window.desktop.savePreferences({finish,style});leaving=true;window.desktop.relaunch();};
$("#open-saved").onclick=async()=>{valid((await window.desktop.openSaved())||{ok:true});};$("#reveal-saved").onclick=async()=>{valid((await window.desktop.revealSaved())||{ok:true});};$("#close-saved").onclick=()=>$("#saved").hidden=true;
document.addEventListener("keydown",async event=>{
  if($("dialog[open]"))return;
  const key=event.key.toLowerCase(),mod=event.ctrlKey||event.metaKey,field=document.activeElement;
  // Panel controls keep focus after a click; let undo/redo through them. Text fields keep their own undo.
  if(["INPUT","TEXTAREA","SELECT"].includes(field?.tagName)){
    if(!(mod&&(key==="z"||key==="y"))||field.tagName==="TEXTAREA"||field.type==="text")return;
    field.blur();// commits a pending number edit first, so undo then reverts it
  }
  if(event.ctrlKey&&event.key==="Tab"){event.preventDefault();cycleTab(event.shiftKey?-1:1);return;}
  if(mod&&/^[1-8]$/.test(event.key)){event.preventDefault();activate(tabs[Number(event.key)-1]);return;}
  if(mod&&key==="z"){event.preventDefault();event.shiftKey?redo():undo();return;}
  if(mod&&key==="y"){event.preventDefault();redo();return;}
  if(mod&&["BracketRight","BracketLeft"].includes(event.code)){event.preventDefault();arrange(event.code==="BracketRight"?(event.shiftKey?"front":"forward"):(event.shiftKey?"back":"backward"));return;}
  if(mod&&key==="0"){event.preventDefault();fitMode=true;computeZoom();drawSelection();return;}
  if(mod&&event.shiftKey&&key==="s"){event.preventDefault();if(!busy)await saveProject();return;}
  if(mod&&key==="o"){event.preventDefault();if(!busy){busy=true;sync();try{await chooseProject();}finally{busy=false;sync();}}return;}
  if(mod&&key==="s"){event.preventDefault();await exportImage("save");return;}
  if(event.key==="Escape"){if(drag){if(drag.kind==="create")annotations=annotations.filter(a=>a.id!==drag.id);else Object.assign(find(drag.id),drag.original);drag=null;}selected=null;setTool("select");render();return;}
  if(["Delete","Backspace"].includes(event.key)){event.preventDefault();deleteSelected();return;}
  if(!mod){const shortcuts={v:"select",n:"number",a:"arrow",r:"rectangle",t:"text",o:"redact",b:"blur"};if(shortcuts[key])setTool(shortcuts[key]);}
});
document.querySelector(".canvas-area").addEventListener("wheel",event=>{if(event.ctrlKey||event.metaKey){event.preventDefault();setZoom(zoom*(event.deltaY>0?.9:1.1));}else if(event.target===interaction){event.preventDefault();viewport.scrollBy({left:event.shiftKey?event.deltaY:event.deltaX,top:event.shiftKey?0:event.deltaY,behavior:"instant"});}},{passive:false});
const preferences=await window.desktop.preferences();if(preferences&&!preferences.error&&Object.keys(preferences).length){({finish,style}=cleanPreferences(preferences));history=new History(state());}
// The account name is only a suggestion: shown as placeholder, used if the signature is on and left empty, never saved.
const userName=await window.desktop.username();if(typeof userName==="string"){renderer.signatureFallback=cleanSignature(userName);$("#signature-text").placeholder=renderer.signatureFallback||"Signature text";}sync();
// Exported module functions are also used by the desktop integration tests; no test IPC is shipped.
export function snapshot(){return {...clone({annotations,finish,style,zoom,composition,selected,tool}),tabs:tabs.length,active:tabs.indexOf(active)};}
export async function exportData(){if(!image)return null;const blob=await renderer.exportPNG(annotations,finish);return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});}
export function renderDiagnostics(){return {...renderer.diagnostics(),previewPixels:canvas.width*canvas.height,selectionPixels:interaction.width*interaction.height};}
