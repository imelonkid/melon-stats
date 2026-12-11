/**
 * 极简无 Cookie 前端埋点脚本（< 1KB）：
 * - 自动上报页面浏览 (pv)，兼容 SPA pushState/popstate
 * - 全局委托监听 [data-track="download"] 点击事件，通过 sendBeacon 异步上报
 */
export const TRACKER_SCRIPT =
  '(function(){' +
  'var s=document.currentScript;if(!s)return;' +
  'var site=s.getAttribute("data-site")||location.hostname;' +
  'var ep=s.getAttribute("data-endpoint")||"/_a/e";' +
  'if(!site||(/^localhost$|^127\\./.test(location.hostname)&&!s.hasAttribute("data-allow-local")))return;' +
  'var last="";' +
  'function send(d){try{var b=JSON.stringify(d);' +
  'if(navigator.sendBeacon&&navigator.sendBeacon(ep,new Blob([b],{type:"application/json"})))return;' +
  'fetch(ep,{method:"POST",headers:{"Content-Type":"application/json"},body:b,keepalive:true,credentials:"omit"}).catch(function(){});' +
  '}catch(_){}}' +
  'function pv(){var p=location.pathname||"/";if(p===last)return;last=p;send({t:"pv",s:site,p:p,r:document.referrer||""});}' +
  'pv();' +
  'var op=history.pushState;if(op){history.pushState=function(){op.apply(this,arguments);pv();};window.addEventListener("popstate",pv);}' +
  'document.addEventListener("click",function(e){' +
  'var el=e.target&&e.target.closest?e.target.closest(\'[data-track="download"]\'):null;if(!el)return;' +
  'var h=el.getAttribute("href")||"";var fn=h?h.split("?")[0].split("/").pop():"download";' +
  'send({t:"download",s:site,p:location.pathname||"/",n:el.getAttribute("data-track-name")||fn||"download",' +
  'm:{platform:el.getAttribute("data-track-platform")||"",version:el.getAttribute("data-track-version")||""}});' +
  '},true);' +
  '})();\n';
