// @ts-nocheck — portage du code de la plateforme Cortoba (pau-vector.js, pau-dwg.js)
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Lecture des plans PAU « vectoriels » (repris de la plateforme Cortoba) :
 *   - PDF vectoriel : aplats de couleur -> zones (palette connue des PAU),
 *     périmètre magenta, voirie projetée, textes ;
 *   - DWG / DXF (AutoCAD) : hachures par calque -> zones, polyligne du
 *     périmètre, voirie, textes ; géoréférencement automatique si le dessin
 *     est en coordonnées Carthage (Lambert Nord / Sud Tunisie).
 * Le lecteur DWG (LibreDWG en WebAssembly, licence GPL) n'est pas intégré au
 * site : il est chargé à la demande depuis jsDelivr, comme sur Cortoba.
 */

import { pauMapply as _pauMapply } from './pau';

/** Plus grand côté (px) de l'image du plan enregistrée. */
export const PAU_IMG_MAX = 4000;

var PAU_PALETTE_CONNUE = [
  ['255,231,158','UAa1','Zone résidentielle isolée'], ['255,223,127','UAa1','Zone résidentielle isolée'],
  ['255,207,158','UAa2','Zone résidentielle jumelée'],
  ['255,127,127','UAa3','Zone résidentielle en bande'], ['255,191,127','UAa3','Zone résidentielle en bande'],
  ['221,165,110','UAa4','Zone résidentielle groupée'],
  ['123,4,6','UBa','Zone du centre ancien'], ['203,6,10','UBa','Zone du centre ancien'],
  ['255,163,255','UBa1','Zone poly-fonctionnelle centrale'], ['250,112,115','UBa1','Zone poly-fonctionnelle centrale'],
  ['255,194,255','UBa2','Zone poly-fonctionnelle péri-centrale'], ['251,152,153','UBa2','Zone poly-fonctionnelle péri-centrale'],
  ['253,206,207','UBa3','Zone poly-fonctionnelle périphérique'],
  ['255,230,214','UBb','Zone civique'], ['255,98,0','UBb','Zone civique'],
  ['154,114,203','UIa','Zone d’activités artisanales et de petits métiers'],
  ['208,113,208','UIb','Zone industrielle'], ['179,0,134','UId','Zone de dépôt'],
  ['146,201,146','UVa','Zone verte aménagée'], ['0,184,92','UVe','Cimetières'], ['0,149,74','UVb','Zone verte équipée'],
  ['254,230,230','UTa','Zone touristique et d’animation'], ['255,255,0','UPb','Zone touristique mixte de la marina'],
  ['224,246,226','NAa','Zone agricole'],
  ['255,255,126','UAa1','Zone d’habitat de faible densité, individuel isolé'], ['255,191,0','UAa2','Zone d’habitat de moyenne densité, individuel jumelé'],
  ['221,110,0','UAa3','Zone d’habitat de forte densité, individuel en bande'], ['221,110,165','UBa','Zone poly-fonctionnelle de forte densité'],
  ['221,221,0','UVe','Cimetières'], ['0,221,0','UVb','Zone verte équipée']
];

function _pauRgb(c){ return c.split(',').map(Number); }
function _pauHex(c){ return '#' + _pauRgb(c).map(function(v){ return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
function _pauColStr(a){
  if (typeof a === 'string'){ var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(a); return m ? [parseInt(m[1],16), parseInt(m[2],16), parseInt(m[3],16)].join(',') : '0,0,0'; }
  if (a && a.length >= 3) return [Math.round(a[0]), Math.round(a[1]), Math.round(a[2])].join(',');
  return '0,0,0';
}
function _pauArea(p){ var a = 0; for (var i = 0, n = p.length; i < n; i++){ var q = p[(i+1) % n]; a += p[i][0]*q[1] - q[0]*p[i][1]; } return a / 2; }
function _pauInRing(r, x, y){ var c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++){ var xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function _pauDP(pts, tol){
  if (pts.length < 3) return pts;
  var keep = new Uint8Array(pts.length); keep[0] = keep[pts.length-1] = 1; var st = [[0, pts.length-1]];
  while (st.length){ var ab = st.pop(), a = ab[0], b = ab[1], md = 0, mi = -1, ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1], dx = bx-ax, dy = by-ay, L = Math.hypot(dx, dy);
    for (var i = a+1; i < b; i++){ var d = L < 1e-9 ? Math.hypot(pts[i][0]-ax, pts[i][1]-ay) : Math.abs(dy*pts[i][0] - dx*pts[i][1] + bx*ay - by*ax) / L; if (d > md){ md = d; mi = i; } }
    if (md > tol){ keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  return pts.filter(function(_, i){ return keep[i]; });
}
function _pauSimplifyRing(r, tol){
  var fi = 0, fd = -1; for (var i = 1; i < r.length; i++){ var d = (r[i][0]-r[0][0])*(r[i][0]-r[0][0]) + (r[i][1]-r[0][1])*(r[i][1]-r[0][1]); if (d > fd){ fd = d; fi = i; } }
  var a = _pauDP(r.slice(0, fi+1), tol), b = _pauDP(r.slice(fi).concat([r[0]]), tol);
  return a.concat(b.slice(1, -1));
}
var _pauTick = function(){ return new Promise(function(res){ setTimeout(res, 0); }); };

// ── Lecture des tracés d'une page (coordonnées en pixels du rendu « viewport ») ──
// pdf.js v5 : constructPath porte l'opération de peinture et un tampon
// [op, x, y, ...] (DrawOPS : 0 moveTo, 1 lineTo, 2 curveTo, 3 quadraticCurveTo, 4 closePath).
function _pauPdfPrimitives(pdfjs, page, viewport){
  var OPS = pdfjs.OPS, vt = viewport.transform;
  return page.getOperatorList().then(function(ol){
    var fn = ol.fnArray, args = ol.argsArray, N = fn.length;
    var ctm = [1,0,0,1,0,0], stack = [], fill = '0,0,0', stroke = '0,0,0', lw = 1;
    var fills = [], strokes = [], images = 0, paths = 0;
    var mul = function(m, n){ return [m[0]*n[0] + m[2]*n[1], m[1]*n[0] + m[3]*n[1], m[0]*n[2] + m[2]*n[3], m[1]*n[2] + m[3]*n[3], m[0]*n[4] + m[2]*n[5] + m[4], m[1]*n[4] + m[3]*n[5] + m[5]]; };
    var M = mul(vt, ctm);
    var P = function(x, y){ return [M[0]*x + M[2]*y + M[4], M[1]*x + M[3]*y + M[5]]; };
    var scaleOf = function(){ return Math.sqrt(Math.abs(M[0]*M[3] - M[1]*M[2])); };
    var FILL = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
    var STROKE = [OPS.stroke, OPS.closeStroke];
    for (var i = 0; i < N; i++){
      var f = fn[i], a = args[i];
      switch (f){
        case OPS.save: stack.push([ctm, fill, stroke, lw]); break;
        case OPS.restore: if (stack.length){ var s = stack.pop(); ctm = s[0]; fill = s[1]; stroke = s[2]; lw = s[3]; M = mul(vt, ctm); } break;
        case OPS.transform: ctm = mul(ctm, a); M = mul(vt, ctm); break;
        case OPS.setFillRGBColor: fill = _pauColStr(a.length === 1 ? a[0] : a); break;
        case OPS.setStrokeRGBColor: stroke = _pauColStr(a.length === 1 ? a[0] : a); break;
        case OPS.setLineWidth: lw = a[0]; break;
        case OPS.paintImageXObject: case OPS.paintJpegXObject: case OPS.paintInlineImageXObject: images++; break;
        case OPS.constructPath: {
          paths++;
          var op = a[0], buf = a[1] && a[1][0], subs = [], cur = null;
          if (!buf || typeof buf.length !== 'number') break;
          for (var k = 0; k < buf.length;){
            var o = buf[k++];
            if (o === 0){ cur = [P(buf[k], buf[k+1])]; subs.push(cur); k += 2; }
            else if (o === 1){ if (!cur){ cur = []; subs.push(cur); } cur.push(P(buf[k], buf[k+1])); k += 2; }
            else if (o === 2){ if (cur) cur.push(P(buf[k+4], buf[k+5])); k += 6; }
            else if (o === 3){ if (cur) cur.push(P(buf[k+2], buf[k+3])); k += 4; }
            else if (o === 4){ /* closePath */ }
            else break;
          }
          if (!subs.length) break;
          if (FILL.indexOf(op) >= 0) fills.push({ c:fill, subs:subs });
          else if (STROKE.indexOf(op) >= 0) strokes.push({ c:stroke, w:Math.round(lw * 100) / 100, sw:lw * scaleOf(), subs:subs });
          break;
        }
      }
    }
    return { fills:fills, strokes:strokes, images:images, paths:paths, ops:N };
  });
}


// ── Statistiques et propositions (couleurs de zones, périmètre, épaisseurs) ──
function _pauVectorStats(prims){
  var area = {}, n = {};
  prims.fills.forEach(function(f){ f.subs.forEach(function(s){ if (s.length >= 3){ area[f.c] = (area[f.c] || 0) + Math.abs(_pauArea(s)); n[f.c] = (n[f.c] || 0) + 1; } }); });
  var total = Object.keys(area).reduce(function(t, c){ return t + area[c]; }, 0) || 1;
  var isGrey = function(c){ var v = _pauRgb(c); return Math.abs(v[0]-v[1]) < 8 && Math.abs(v[1]-v[2]) < 8; };
  var colors = Object.keys(area).filter(function(c){ return !isGrey(c) && c !== '255,0,255' && area[c] / total > 0.0005 && n[c] >= 3; })
    .sort(function(a, b){ return area[b] - area[a]; }).map(function(c){
      var v = _pauRgb(c), best = null, bd = 1e9;
      PAU_PALETTE_CONNUE.forEach(function(p){ var w = _pauRgb(p[0]), d = Math.hypot(v[0]-w[0], v[1]-w[1], v[2]-w[2]); if (d < bd){ bd = d; best = p; } });
      return { c:c, hex:_pauHex(c), part:area[c] / total, n:n[c], code:bd <= 14 ? best[1] : '', libelle:bd <= 14 ? best[2] : '', include:true, connu:bd <= 14 };
    });
  var zn = 0; colors.forEach(function(c){ if (!c.code){ c.code = 'Z' + (++zn); c.include = c.part >= 0.005; } });
  // Épaisseurs de traits noirs : nombre de tracés et de longs tracés
  var widths = {};
  prims.strokes.forEach(function(s){
    if (s.c === '255,255,255' || s.c === '255,0,255') return;
    var key = s.c + '|' + s.w, o = widths[key] || (widths[key] = { k:key, c:s.c, hex:_pauHex(s.c), w:s.w, n:0, long:0 });
    s.subs.forEach(function(p){ o.n++; var L = 0; for (var i = 1; i < p.length; i++) L += Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]); if (L > 40) o.long++; });
  });
  var wl = Object.keys(widths).map(function(k){ return widths[k]; }).sort(function(a, b){ return b.n - a.n; });
  // Voirie projetée : trait noir 1,08 (exports AutoCAD courants), sinon le trait noir épais le plus fourni en longs tracés
  var voirie = wl.filter(function(o){ return o.c === '0,0,0' && Math.abs(o.w - 1.08) < 0.01; })[0] ||
    wl.filter(function(o){ return o.c === '0,0,0' && o.w >= 3 && o.long >= 20; }).sort(function(a, b){ return b.long - a.long; })[0];
  // Voies du fond : le style de trait (toutes couleurs) le plus riche en longs tracés
  var voies = wl.filter(function(o){ return o !== voirie; }).sort(function(a, b){ return b.long - a.long; })[0];
  var perim = prims.fills.some(function(f){ return f.c === '255,0,255'; }) || prims.strokes.some(function(s){ return s.c === '255,0,255'; });
  var textN = prims.fills.filter(function(f){ return f.c === '0,0,0'; }).length;
  return { colors:colors, widths:wl, voirieW:voirie ? voirie.k : null, voiesW:voies ? voies.k : null, perimColor:perim ? '255,0,255' : '', textN:textN,
           vector:prims.paths > 2000 && prims.fills.length > 200 };
}

// ── Fusion des triangles d'une couleur : arêtes partagées annulées -> anneaux (px) ──
function _pauUnion(fills, match, keepDegenerate){
  var K = function(p){ return Math.round(p[0]*20) + ',' + Math.round(p[1]*20); };
  var cnt = new Map();
  fills.forEach(function(f){ if (!match(f.c)) return; f.subs.forEach(function(s){
    if (s.length < 3) return;
    // Triangles d'aire nulle : gardés pour les textes (ils relient les bandes de triangles des lettres),
    // écartés pour les zones (ils créeraient des ponts dans les contours)
    if (!keepDegenerate && Math.abs(_pauArea(s)) < 1e-9) return;
    for (var i = 0; i < s.length; i++){ var p = K(s[i]), q = K(s[(i+1) % s.length]); if (p === q) continue; var k = p < q ? p + '|' + q : q + '|' + p; cnt.set(k, (cnt.get(k) || 0) + 1); }
  }); });
  var edges = []; cnt.forEach(function(v, k){ if (v % 2) edges.push(k.split('|')); });
  var adj = new Map(); edges.forEach(function(e, i){ e.forEach(function(v){ var l = adj.get(v); if (!l){ l = []; adj.set(v, l); } l.push(i); }); });
  var used = new Uint8Array(edges.length), rings = [];
  for (var i = 0; i < edges.length; i++){
    if (used[i]) continue; used[i] = 1; var st = edges[i][0], cur = edges[i][1], ring = [st];
    while (cur !== st){ ring.push(cur); var l = adj.get(cur), nx = -1; for (var t = 0; t < l.length; t++) if (!used[l[t]]){ nx = l[t]; break; } if (nx < 0) break; used[nx] = 1; var e = edges[nx]; cur = e[0] === cur ? e[1] : e[0]; }
    if (ring.length >= 3) rings.push(ring.map(function(v){ var a = v.split(','); return [a[0]/20, a[1]/20]; }));
  }
  return rings;
}
function _pauBBox(r){ var b = [1e18, 1e18, -1e18, -1e18]; r.forEach(function(p){ if (p[0]<b[0])b[0]=p[0]; if (p[1]<b[1])b[1]=p[1]; if (p[0]>b[2])b[2]=p[0]; if (p[1]>b[3])b[3]=p[1]; }); return b; }

// Périmètre : tirets de la couleur choisie reliés en boucle (px). Ouvert côté mer : fermé tout droit.
function _pauPerimeter(prims, color){
  if (!color) return null;
  // DWG : polyligne fermée d'un calque (« L:<calque> »), la plus grande
  if (/^L:/.test(color)){
    var rs = (prims.closed || {})[color.slice(2)] || [], best = null, ba = 0;
    rs.forEach(function(r){ var ar = Math.abs(_pauArea(r)); if (ar > ba){ ba = ar; best = r; } });
    return best ? best.slice() : null;
  }
  var pts = [];
  prims.fills.forEach(function(f){ if (f.c !== color) return; var all = [].concat.apply([], f.subs); if (!all.length) return;
    pts.push([all.reduce(function(a, p){ return a + p[0]; }, 0) / all.length, all.reduce(function(a, p){ return a + p[1]; }, 0) / all.length]); });
  prims.strokes.forEach(function(s){ if (s.c !== color) return; s.subs.forEach(function(p){ if (p.length) pts.push([(p[0][0] + p[p.length-1][0]) / 2, (p[0][1] + p[p.length-1][1]) / 2]); }); });
  if (pts.length < 4) return null;
  // Chaîne au plus proche voisin, depuis une extrémité probable (point le plus isolé)
  var near = function(i){ var bd = 1e18; for (var j = 0; j < pts.length; j++) if (j !== i){ var d = (pts[j][0]-pts[i][0])*(pts[j][0]-pts[i][0]) + (pts[j][1]-pts[i][1])*(pts[j][1]-pts[i][1]); if (d < bd) bd = d; } return bd; };
  var used = new Uint8Array(pts.length), cur = 0, tour, gaps = [];
  tour = [pts[0]]; used[0] = 1;
  for (var k = 1; k < pts.length; k++){
    var bi = -1, bd = 1e18;
    for (var i = 0; i < pts.length; i++) if (!used[i]){ var d = (pts[i][0]-pts[cur][0])*(pts[i][0]-pts[cur][0]) + (pts[i][1]-pts[cur][1])*(pts[i][1]-pts[cur][1]); if (d < bd){ bd = d; bi = i; } }
    used[bi] = 1; cur = bi; tour.push(pts[bi]); gaps.push(Math.sqrt(bd));
  }
  // Un grand saut dans la chaîne = départ au milieu : on recoud en partant du saut
  var med = gaps.slice().sort(function(a, b){ return a - b; })[Math.floor(gaps.length / 2)] || 1, jump = -1, jv = 0;
  gaps.forEach(function(g, i){ if (g > med * 8 && g > jv){ jv = g; jump = i + 1; } });
  if (jump > 0) tour = tour.slice(jump).concat(tour.slice(0, jump).reverse());
  // Limite ouverte (souvent arrêtée sur la côte) : fermeture par un détour vers l'extérieur,
  // à 10 % de l'ouverture, pour garder les zones côtières sans englober la légende
  var A = tour[0], B = tour[tour.length - 1], gap = Math.hypot(B[0]-A[0], B[1]-A[1]);
  var step = gaps.slice().sort(function(a, b){ return a - b; })[Math.floor(gaps.length * 0.9)] || 1;
  if (gap > step * 6){
    var cx = 0, cy = 0; tour.forEach(function(p){ cx += p[0]; cy += p[1]; }); cx /= tour.length; cy /= tour.length;
    var nx = -(B[1]-A[1]) / gap, ny = (B[0]-A[0]) / gap, mx = (A[0]+B[0]) / 2, my = (A[1]+B[1]) / 2;
    if ((mx - cx) * nx + (my - cy) * ny < 0){ nx = -nx; ny = -ny; }
    var off = gap * 0.1;
    tour.push([B[0] + nx*off, B[1] + ny*off], [A[0] + nx*off, A[1] + ny*off]);
    tour.ouvert = true;
  }
  return tour;
}

// ── Extraction complète, après calage : fit = { M } (px -> [lng, lat]) ──
// opts : { colors:[{c, code, libelle, include}], perimColor, voirieW, voiesW, textes:true }
function _pauVectorExtract(prims, opts, fit, onProg){
  var prog = onProg || function(){};
  var T = function(p){ return _pauMapply(fit.M, p[0], p[1]); };
  // Mètres par pixel (pour la simplification et les surfaces)
  var a = T([0, 0]), b = T([1000, 0]), lat0 = a[1], kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  var mpp = Math.hypot((b[0]-a[0])*kx, (b[1]-a[1])*ky) / 1000;
  var m2 = function(r){ return Math.abs(_pauArea(r)) * mpp * mpp; };
  var LL = function(r){ var q = r.map(function(p){ var t = T(p); return [+t[0].toFixed(6), +t[1].toFixed(6)]; }); q.push(q[0]); return q; };
  var out = { zones:{ type:'FeatureCollection', features:[] }, textes:null, voirie:null, voies:null, stats:{} };
  var chain = Promise.resolve();
  // Périmètre
  var per = _pauPerimeter(prims, opts.perimColor), perPx = null;
  if (per){
    perPx = _pauSimplifyRing(per, 0.8 / mpp);
    var q = LL(perPx); if (_pauArea(q) < 0) q.reverse();
    out.zones.features.push({ type:'Feature', properties:{ zone:'PERIMETRE', libelle:'Périmètre du PAU', couleur:'#ff00ff' }, geometry:{ type:'Polygon', coordinates:[q] } });
  }
  var perBB = perPx ? _pauBBox(perPx) : null;
  var keepAt = function(x, y){ return !perPx || _pauInRing(perPx, x, y); };
  var inBB = function(p){ if (!perBB) return true; var mx = (perBB[2]-perBB[0]) * 0.03, my = (perBB[3]-perBB[1]) * 0.03; return p[0] > perBB[0]-mx && p[0] < perBB[2]+mx && p[1] > perBB[1]-my && p[1] < perBB[3]+my; };
  // Zones, couleur par couleur
  (opts.colors || []).filter(function(c){ return c.include && c.code; }).forEach(function(col){
    chain = chain.then(function(){
      prog('Zones ' + col.code + '…');
      return _pauTick().then(function(){
        var rs = _pauUnion(prims.fills, function(c){ return c === col.c; }).map(function(r){ return { p:r, a:Math.abs(_pauArea(r)), bb:_pauBBox(r) }; })
          .filter(function(r){ return r.a * mpp * mpp >= 2; }).sort(function(x, y){ return y.a - x.a; });
        for (var i = 0; i < rs.length; i++){
          var r = rs[i], t = [(r.p[0][0] + r.p[1][0]) / 2 + 1e-3, (r.p[0][1] + r.p[1][1]) / 2 + 1e-3]; r.parent = null;
          for (var j = i - 1; j >= 0; j--){ var o = rs[j];
            if (o.a > r.a && t[0] >= o.bb[0] && t[0] <= o.bb[2] && t[1] >= o.bb[1] && t[1] <= o.bb[3] && _pauInRing(o.p, t[0], t[1])){ r.parent = o; break; } }
          r.depth = r.parent ? r.parent.depth + 1 : 0;
        }
        var nb = 0, tol = 0.4 / mpp;
        rs.filter(function(r){ return r.depth % 2 === 0 && r.a * mpp * mpp >= 60; }).forEach(function(o){
          // Polygones hors périmètre (pastilles de légende, cartouche) écartés
          var c0 = o.p[0], cx = (o.bb[0] + o.bb[2]) / 2, cy = (o.bb[1] + o.bb[3]) / 2;
          if (perPx && !keepAt(cx, cy) && !keepAt(c0[0], c0[1])) return;
          // Sans périmètre : les pastilles de légende (petits rectangles droits) sont écartées
          if (!perPx){ var sr = _pauSimplifyRing(o.p, 1.5), bw = o.bb[2] - o.bb[0], bh = o.bb[3] - o.bb[1];
            if (sr.length <= 5 && o.a > 0.97 * bw * bh && o.a * mpp * mpp < 20000) return; }
          var holes = rs.filter(function(h){ return h.parent === o; });
          var ring = function(rr, outer){ var q = LL(_pauSimplifyRing(rr, tol)); if ((_pauArea(q) > 0) !== outer) q.reverse(); return q; };
          out.zones.features.push({ type:'Feature', properties:{ zone:col.code, libelle:col.libelle || '', couleur:col.hex,
            surface_m2:Math.round((o.a - holes.reduce(function(s, h){ return s + h.a; }, 0)) * mpp * mpp) },
            geometry:{ type:'Polygon', coordinates:[ring(o.p, true)].concat(holes.map(function(h){ return ring(h.p, false); })) } });
          nb++;
        });
        out.stats[col.code] = (out.stats[col.code] || 0) + nb;
      });
    });
  });
  // Textes (aplats noirs), voirie projetée, voies du fond
  chain = chain.then(function(){
    // DWG / DXF : vrais textes, en points (texte, hauteur en mètres, angle en degrés, ancrage)
    if (prims.dwg){
      if (!opts.textes || typeof _pauDwgTexteOk === 'undefined') return;
      var tf = prims.texts.filter(function(t){ return _pauDwgTexteOk(t) && inBB(t.p) && t.h * mpp >= 0.3; }).map(function(t){
        var q = T(t.p);
        return { type:'Feature', properties:{ t:t.t, h:+(t.h * mpp).toFixed(2), r:Math.round(((t.r * 180 / Math.PI) % 360 + 360) % 360 * 10) / 10, ax:t.ax || 0, ay:t.ay == null ? 1 : t.ay },
          geometry:{ type:'Point', coordinates:[+q[0].toFixed(6), +q[1].toFixed(6)] } };
      });
      if (tf.length) out.textes = { type:'FeatureCollection', properties:{ role:'textes' }, features:tf };
      return;
    }
    if (opts.textes === false || !prims.fills.some(function(f){ return f.c === '0,0,0'; })) return;
    prog('Textes du plan…');
    return _pauTick().then(function(){
      var rings = _pauUnion(prims.fills, function(c){ return c === '0,0,0'; }, true).filter(function(r){ return inBB(r[0]); })
        .map(function(r){ return _pauSimplifyRing(r, 0.2 / mpp); }).filter(function(r){ return r.length >= 3; });
      if (rings.length) out.textes = { type:'Feature', properties:{ role:'textes' }, geometry:{ type:'MultiPolygon', coordinates:rings.map(function(r){ return [LL(r)]; }) } };
    });
  });
  var lines = function(w, minM, tolM){
    var res = [];
    prims.strokes.forEach(function(s){ if ((s.k || s.c + '|' + s.w) !== w) return; s.subs.forEach(function(p){
      if (p.length < 2 || !inBB(p[0]) || !inBB(p[p.length-1])) return;
      var L = 0; for (var i = 1; i < p.length; i++) L += Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]);
      if (L * mpp < minM) return;
      res.push(_pauDP(p, tolM / mpp).map(function(pt){ var t = T(pt); return [+t[0].toFixed(6), +t[1].toFixed(6)]; }));
    }); });
    return res.length ? { type:'Feature', properties:{}, geometry:{ type:'MultiLineString', coordinates:res } } : null;
  };
  chain = chain.then(function(){
    prog('Voirie et voies…');
    return _pauTick().then(function(){
      if (opts.voirieW != null) out.voirie = lines(opts.voirieW, 0, 0.3);
      if (opts.voiesW != null) out.voies = lines(opts.voiesW, 80, 1.5);
      return out;
    });
  });
  return chain;
}


// ── Couleurs AutoCAD (ACI) -> RVB ──
function _pauAci(i){
  var base = { 1:'255,0,0', 2:'255,255,0', 3:'0,255,0', 4:'0,255,255', 5:'0,0,255', 6:'255,0,255', 7:'0,0,0', 8:'128,128,128', 9:'192,192,192',
               250:'51,51,51', 251:'80,80,80', 252:'105,105,105', 253:'130,130,130', 254:'190,190,190', 255:'255,255,255' };
  if (base[i]) return base[i];
  if (i < 10 || i > 249) return '0,0,0';
  var h = (Math.floor(i / 10) - 1) * 15, sub = i % 10, v = [255, 204, 153, 127, 76][Math.floor(sub / 2)], s = sub % 2 ? 0.5 : 1;
  var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r, g, b;
  if (h < 60){ r = c; g = x; b = 0; } else if (h < 120){ r = x; g = c; b = 0; } else if (h < 180){ r = 0; g = c; b = x; }
  else if (h < 240){ r = 0; g = x; b = c; } else if (h < 300){ r = x; g = 0; b = c; } else { r = c; g = 0; b = x; }
  return [Math.floor(r + m), Math.floor(g + m), Math.floor(b + m)].join(',');
}
function _pauRgbInt(n){ return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(','); }

// ── Carthage (Clarke 1880 IGN) Lambert Nord / Sud Tunisie -> WGS84 ──
var PAU_CRS_TN = [
  { id:'22392', nom:'Carthage / Sud Tunisie (EPSG:22392)', lat0:33.3 },
  { id:'22391', nom:'Carthage / Nord Tunisie (EPSG:22391)', lat0:36 }
];
function _pauLccToWgs(crs, x, y){
  var a = 6378249.2, b = 6356515, e2 = 1 - b*b / (a*a), e = Math.sqrt(e2), k0 = 0.999625544, D = Math.PI / 180;
  var p0 = crs.lat0 * D, l0 = 9.9 * D, n = Math.sin(p0);
  var tf = function(p){ var s = Math.sin(p); return Math.tan(Math.PI/4 - p/2) / Math.pow((1 - e*s) / (1 + e*s), e/2); };
  var m0 = Math.cos(p0) / Math.sqrt(1 - e2 * n * n), F = m0 / (n * Math.pow(tf(p0), n)), r0 = a * F * k0 * Math.pow(tf(p0), n);
  var dx = x - 500000, dy = r0 - (y - 300000), r = Math.sqrt(dx*dx + dy*dy), t = Math.pow(r / (a * k0 * F), 1/n);
  var lam = Math.atan2(dx, dy) / n + l0, phi = Math.PI/2 - 2 * Math.atan(t);
  for (var i = 0; i < 8; i++){ var s = Math.sin(phi); phi = Math.PI/2 - 2 * Math.atan(t * Math.pow((1 - e*s) / (1 + e*s), e/2)); }
  // Clarke -> géocentrique, décalage (-263, 6, 431), -> WGS84
  var sp = Math.sin(phi), N = a / Math.sqrt(1 - e2 * sp * sp);
  var X = N * Math.cos(phi) * Math.cos(lam) - 263, Y = N * Math.cos(phi) * Math.sin(lam) + 6, Z = N * (1 - e2) * sp + 431;
  var A = 6378137, f = 1 / 298.257223563, E2 = f * (2 - f), pp = Math.sqrt(X*X + Y*Y), la = Math.atan2(Z, pp * (1 - E2));
  for (var j = 0; j < 6; j++){ var sl = Math.sin(la), Nw = A / Math.sqrt(1 - E2 * sl * sl); la = Math.atan2(Z + E2 * Nw * sl, pp); }
  return [Math.atan2(Y, X) / D, la / D];
}
// Coordonnées du dessin -> hypothèses de système (avec ou sans le « 5 » des centaines de milliers)
function _pauDwgGeorefGuess(cx, cy, ref){
  var out = [];
  PAU_CRS_TN.forEach(function(crs){
    [0, 500000].forEach(function(ox){
      if (ox && cx > 200000) return;
      var ll = _pauLccToWgs(crs, cx + ox, cy);
      if (!(ll[0] > 7.4 && ll[0] < 11.7 && ll[1] > 30.2 && ll[1] < 37.6)) return;
      var d = ref ? Math.hypot((ll[0] - ref[0]) * Math.cos(ref[1] * Math.PI / 180), ll[1] - ref[1]) : 0;
      out.push({ id:crs.id + (ox ? '+5' : ''), crs:crs, ox:ox, nom:crs.nom + (ox ? ', X sans le 5 des centaines de milliers' : ''), ll:ll, d:d });
    });
  });
  return out.sort(function(p, q){ return p.d - q.d; });
}

// ── Géométrie ──
function _pauArcPts(cx, cy, r, a0, a1, ccw){
  if (ccw){ while (a1 <= a0) a1 += 2*Math.PI; } else { while (a1 >= a0) a1 -= 2*Math.PI; }
  var n = Math.max(2, Math.min(64, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 18)))), pts = [];
  for (var i = 0; i <= n; i++){ var a = a0 + (a1 - a0) * i / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
}
// Sommets avec renflement (bulge) -> points
function _pauBulgePts(vs, closed){
  var out = [], n = vs.length;
  for (var i = 0; i < n; i++){
    var p = vs[i]; out.push([p.x, p.y]);
    if (!closed && i === n - 1) break;
    var q = vs[(i + 1) % n], bg = p.bulge || 0;
    if (Math.abs(bg) > 1e-6){
      var dx = q.x - p.x, dy = q.y - p.y, c = Math.hypot(dx, dy); if (c < 1e-9) continue;
      var th = 4 * Math.atan(bg), r = c / (2 * Math.sin(th / 2)), mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      var h = r * Math.cos(th / 2), cx = mx - h * dy / c, cy = my + h * dx / c;
      var a0 = Math.atan2(p.y - cy, p.x - cx), a1 = Math.atan2(q.y - cy, q.x - cx);
      var arc = _pauArcPts(cx, cy, Math.abs(r), a0, a1, bg > 0); out.push.apply(out, arc.slice(1, -1));
    }
  }
  return out;
}
// Arêtes d'un contour de hachure (souvent dans le désordre) -> anneau
function _pauEdgesRing(edges){
  var segs = [];
  edges.forEach(function(e){
    if (e.type === 1 && e.start && e.end) segs.push([[e.start.x, e.start.y], [e.end.x, e.end.y]]);
    else if (e.type === 2 && e.center){ var a0 = e.startAngle, a1 = e.endAngle;
      segs.push(e.isCCW ? _pauArcPts(e.center.x, e.center.y, e.radius, a0, a1, true) : _pauArcPts(e.center.x, e.center.y, e.radius, -a0, -a1, false)); }
    else if (e.type === 3 && e.center){ var mj = e.endPoint || e.majorAxisEndPoint || { x:e.radius || 1, y:0 }, R = Math.hypot(mj.x, mj.y), rot = Math.atan2(mj.y, mj.x), ratio = e.lengthOfMinorAxis || e.axisRatio || 1;
      var ccw = !!e.isCCW, s0 = ccw ? e.startAngle : -e.startAngle, s1 = ccw ? e.endAngle : -e.endAngle;
      segs.push(_pauArcPts(0, 0, 1, s0, s1, ccw).map(function(u){ var x = u[0] * R, y = u[1] * R * ratio; return [e.center.x + x*Math.cos(rot) - y*Math.sin(rot), e.center.y + x*Math.sin(rot) + y*Math.cos(rot)]; })); }
    else if (e.type === 4){ var cp = (e.fitDatum && e.fitDatum.length ? e.fitDatum : e.controlPoints) || []; if (cp.length >= 2) segs.push(cp.map(function(p){ return [p.x, p.y]; })); }
  });
  if (!segs.length) return [];
  var ring = segs.shift().slice(), d2 = function(a, b){ return (a[0]-b[0])*(a[0]-b[0]) + (a[1]-b[1])*(a[1]-b[1]); };
  while (segs.length){
    var end = ring[ring.length - 1], bi = 0, bd = 1e30, rev = false;
    for (var i = 0; i < segs.length; i++){ var s = segs[i], da = d2(end, s[0]), db = d2(end, s[s.length-1]);
      if (da < bd){ bd = da; bi = i; rev = false; } if (db < bd){ bd = db; bi = i; rev = true; } }
    var sg = segs.splice(bi, 1)[0]; if (rev) sg = sg.slice().reverse();
    ring.push.apply(ring, sg.slice(bd < 1e-8 ? 1 : 0));
  }
  if (ring.length > 1 && d2(ring[0], ring[ring.length-1]) < 1e-8) ring.pop();
  return ring;
}
function _pauSplinePts(e){
  var cp = e.fitPoints && e.fitPoints.length >= 2 ? e.fitPoints : e.controlPoints || [];
  return cp.map(function(p){ return [p.x, p.y]; });
}

// ── Base DWG -> primitives (coordonnées du dessin, en unités du DWG) ──
function _pauDwgPrims(db){
  var layers = {}; ((db.tables && db.tables.LAYER && db.tables.LAYER.entries) || []).forEach(function(l){ layers[l.name] = l; });
  var blocks = {}, ms = null; ((db.tables && db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || []).forEach(function(b){
    blocks[b.name] = b; if (/^\*model_space$/i.test(b.name)) ms = b; });
  var layColor = function(ln){ var l = layers[ln]; if (!l) return '0,0,0'; return l.colorIndex === 256 || l.colorIndex == null ? _pauRgbInt(l.color || 0) : _pauAci(Math.abs(l.colorIndex)); };
  var hidden = function(ln){ var l = layers[ln]; return !!(l && (l.off || l.frozen || l.colorIndex < 0)); };
  var colorOf = function(e, ln, inh){
    if (e.colorIndex === 256 || e.colorIndex == null) return layColor(ln);
    if (e.colorIndex === 0) return inh || '0,0,0';
    if (e.color != null && e.color !== 16777215 && e.colorIndex > 255) return _pauRgbInt(e.color);
    return _pauAci(e.colorIndex);
  };
  var fills = [], strokes = [], texts = [], closed = {}, opens = {}, stats = { hatch:0, ent:0, ins:0 }, PERIM_RE = /p[ée]rim|limit/i;
  var addClosed = function(ln, ring){ if (ring.length >= 3) (closed[ln] || (closed[ln] = [])).push(ring); };
  // Transformation affine 2D [a, b, c, d, e, f] : x' = a x + c y + e, y' = b x + d y + f
  var mul = function(m, n){ return [m[0]*n[0] + m[2]*n[1], m[1]*n[0] + m[3]*n[1], m[0]*n[2] + m[2]*n[3], m[1]*n[2] + m[3]*n[3], m[0]*n[4] + m[2]*n[5] + m[4], m[1]*n[4] + m[3]*n[5] + m[5]]; };
  var walk = function(ents, M, depth, inhLayer, inhColor){
    var T = function(p){ return [M[0]*p[0] + M[2]*p[1] + M[4], M[1]*p[0] + M[3]*p[1] + M[5]]; };
    var Ts = function(pts){ return pts.map(T); };
    var sc = Math.sqrt(Math.abs(M[0]*M[3] - M[1]*M[2]));
    ents.forEach(function(e){
      if (!e || e.isVisible === false) return;
      if (depth === 0 && ms && e.ownerBlockRecordSoftId && e.ownerBlockRecordSoftId !== ms.handle) return;   // espace papier
      var ln = (e.layer === '0' && inhLayer) ? inhLayer : e.layer, hid = hidden(ln), c = colorOf(e, ln, inhColor);
      stats.ent++;
      var st = function(pts, isClosed){ if (pts.length < 2) return; var q = Ts(pts);
        if (!isClosed && q.length > 3 && Math.hypot(q[0][0] - q[q.length-1][0], q[0][1] - q[q.length-1][1]) < 1e-3){ q.pop(); isClosed = true; }
        if (isClosed) addClosed(ln, q); else if (PERIM_RE.test(ln)) (opens[ln] || (opens[ln] = [])).push(q);
        if (hid) return;
        strokes.push({ c:c, k:'L:' + ln, lay:ln, w:ln, sw:1, subs:[isClosed ? q.concat([q[0]]) : q] }); };
      switch (e.type){
        case 'LINE': st([[e.startPoint.x, e.startPoint.y], [e.endPoint.x, e.endPoint.y]]); break;
        case 'LWPOLYLINE': { var cl = !!(e.flag & 512); st(_pauBulgePts(e.vertices || [], cl), cl); break; }
        case 'POLYLINE2D': case 'POLYLINE3D': { var cl2 = !!(e.flag & 1); st(_pauBulgePts((e.vertices || []).filter(function(v){ return !(v.flag & 16); }), cl2), cl2); break; }
        case 'ARC': st(_pauArcPts(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle, true)); break;
        case 'CIRCLE': { var cc = _pauArcPts(e.center.x, e.center.y, e.radius, 0, 2*Math.PI - 1e-9, true); cc.pop(); st(cc, true); break; }
        case 'ELLIPSE': { var mj = e.majorAxisEndPoint, R = Math.hypot(mj.x, mj.y), rot = Math.atan2(mj.y, mj.x);
          var full = Math.abs(e.endAngle - e.startAngle) > 2*Math.PI - 1e-3;
          var ep = _pauArcPts(0, 0, 1, e.startAngle, e.endAngle, true).map(function(u){ var x = u[0]*R, y = u[1]*R*e.axisRatio; return [e.center.x + x*Math.cos(rot) - y*Math.sin(rot), e.center.y + x*Math.sin(rot) + y*Math.cos(rot)]; });
          if (full) ep.pop(); st(ep, full); break; }
        case 'SPLINE': st(_pauSplinePts(e), !!(e.flag & 1)); break;
        case 'SOLID': case 'TRACE': { var sp = ['corner1Point', 'corner2Point', 'corner4Point', 'corner3Point'].map(function(k){ return e[k]; }).filter(Boolean).map(function(p){ return [p.x, p.y]; });
          if (sp.length >= 3 && !hid) fills.push({ c:'L:' + ln + '|' + c, rgb:c, lay:ln, solid:true, subs:[Ts(sp)] }); break; }
        case 'HATCH': {
          var rings = (e.boundaryPaths || []).map(function(p){
            if (p.vertices && p.vertices.length) return _pauBulgePts(p.vertices, true);
            return _pauEdgesRing(p.edges || []);
          }).filter(function(r){ return r.length >= 3; }).map(Ts);
          if (!rings.length) break;
          stats.hatch++;
          rings.forEach(function(r){ addClosed(ln, r); });
          if (!hid) fills.push({ c:'L:' + ln + '|' + c, rgb:c, lay:ln, solid:!!e.solidFill, pat:e.patternName || '', subs:rings });
          break; }
        case 'TEXT': case 'MTEXT': {
          if (hid) break;
          var p = e.type === 'TEXT' ? (e.halign || e.valign ? e.endPoint : e.startPoint) || e.startPoint : e.insertionPoint;
          var txt = String(e.text || '').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/\\P/g, ' ').replace(/[{}]/g, '').replace(/\\~/g, ' ').trim();
          if (!p || !txt) break;
          var rot2 = e.type === 'TEXT' ? (e.rotation || 0) : (e.direction ? Math.atan2(e.direction.y, e.direction.x) : (e.rotation || 0));
          var hgt = e.textHeight || 1, q = T([p.x, p.y]);
          // Ancrage en fractions de la boîte du texte (ax : 0 gauche, 1 droite ; ay : 0 haut, 1 bas / ligne de base)
          var att = e.attachmentPoint || 1, ax, ay;
          if (e.type === 'MTEXT'){ ax = ((att - 1) % 3) / 2; ay = Math.floor((att - 1) / 3) / 2; }
          else { var hj = e.halign || 0, vj = e.valign || 0; ax = hj === 2 ? 1 : (hj === 1 || hj === 4 || hj === 3 || hj === 5) ? 0.5 : 0; ay = vj === 3 ? 0 : vj === 2 || hj === 4 ? 0.5 : 1; }
          texts.push({ p:q, h:hgt * sc, r:rot2 + Math.atan2(M[1], M[0]), t:txt.slice(0, 120), c:c, mt:e.type === 'MTEXT', att:att, ax:ax, ay:ay, lay:ln });
          break; }
        case 'INSERT': {
          var b = blocks[e.name]; if (!b || !b.entities || depth > 4) break;
          stats.ins++;
          var bp = b.basePoint || { x:0, y:0 }, ip = e.insertionPoint || { x:0, y:0 }, r = e.rotation || 0, sx = e.xScale || 1, sy = e.yScale || 1;
          var nc = e.columnCount > 1 ? Math.min(e.columnCount, 50) : 1, nr = e.rowCount > 1 ? Math.min(e.rowCount, 50) : 1;
          for (var ci = 0; ci < nc; ci++) for (var ri = 0; ri < nr; ri++){
            var ox = ci * (e.columnSpacing || 0), oy = ri * (e.rowSpacing || 0);
            var L = [Math.cos(r)*sx, Math.sin(r)*sx, -Math.sin(r)*sy, Math.cos(r)*sy, 0, 0];
            L[4] = ip.x + Math.cos(r)*ox - Math.sin(r)*oy - (L[0]*bp.x + L[2]*bp.y); L[5] = ip.y + Math.sin(r)*ox + Math.cos(r)*oy - (L[1]*bp.x + L[3]*bp.y);
            walk(b.entities, mul(M, L), depth + 1, ln, c);
          }
          break; }
      }
    });
  };
  walk(db.entities || [], [1, 0, 0, 1, 0, 0], 0, null, null);
  // Périmètres dessinés en plusieurs polylignes ouvertes jointives : morceaux recousus bout à bout
  Object.keys(opens).forEach(function(ln){
    var segs = opens[ln].filter(function(s){ return s.length >= 2; }), d = function(a, b){ return Math.hypot(a[0]-b[0], a[1]-b[1]); };
    if (segs.length > 400) return;
    while (segs.length){
      var ring = segs.shift().slice(), tol = 0.05, grown = true;
      while (grown && segs.length){
        grown = false; var end = ring[ring.length - 1];
        for (var i = 0; i < segs.length; i++){ var s = segs[i];
          if (d(end, s[0]) < tol){ ring = ring.concat(s.slice(1)); segs.splice(i, 1); grown = true; break; }
          if (d(end, s[s.length-1]) < tol){ ring = ring.concat(s.slice(0, -1).reverse()); segs.splice(i, 1); grown = true; break; } }
      }
      if (ring.length > 3 && d(ring[0], ring[ring.length-1]) < tol){ ring.pop(); addClosed(ln, ring); }
    }
  });
  return { fills:fills, strokes:strokes, texts:texts, closed:closed, layers:layers, stats:stats };
}

// ── Emprise utile : celle des hachures (le PAU), sinon quantiles de tout le dessin ──
function _pauDwgExtent(w){
  var xs = [], ys = [], push = function(p){ if (isFinite(p[0]) && isFinite(p[1])){ xs.push(p[0]); ys.push(p[1]); } };
  // Hachures : on écarte celles dont le centre est très loin du gros des autres (objets égarés du dessin)
  var cs = []; w.fills.forEach(function(f){ f.subs.forEach(function(s){ var b = _pauBBox(s); cs.push([(b[0]+b[2])/2, (b[1]+b[3])/2, s]); }); });
  if (cs.length >= 8){
    var med = function(a){ a = a.slice().sort(function(p, q){ return p - q; }); return [a[Math.floor(a.length / 2)], a[Math.floor(a.length * 0.9)] - a[Math.floor(a.length * 0.1)]]; };
    var mx0 = med(cs.map(function(c){ return c[0]; })), my0 = med(cs.map(function(c){ return c[1]; })), R = Math.max(mx0[1], my0[1], 50) * 2;
    cs.forEach(function(c){ if (Math.abs(c[0] - mx0[0]) < R && Math.abs(c[1] - my0[0]) < R) c[2].forEach(push); });
  }
  var fromFills = xs.length > 20;
  if (!fromFills) w.strokes.forEach(function(s){ s.subs.forEach(function(p){ push(p[0]); push(p[p.length-1]); }); });
  if (!xs.length) return null;
  xs.sort(function(a, b){ return a - b; }); ys.sort(function(a, b){ return a - b; });
  var q = fromFills ? 0 : 0.005, at = function(a, t){ return a[Math.min(a.length - 1, Math.max(0, Math.round(t * (a.length - 1))))]; };
  var x0 = at(xs, q), x1 = at(xs, 1 - q), y0 = at(ys, q), y1 = at(ys, 1 - q), mx = (x1 - x0) * 0.08 || 10, my = (y1 - y0) * 0.08 || 10;
  return [x0 - mx, y0 - my, x1 + mx, y1 + my];
}

// ── Primitives en pixels de l'image + statistiques au format de pau-vector.js ──
function _pauDwgToPx(w, maxPx){
  var ext = _pauDwgExtent(w); if (!ext) throw new Error('Dessin vide (aucune entité lisible dans l’espace objet)');
  var W = ext[2] - ext[0], H = ext[3] - ext[1], k = (maxPx || 5000) / Math.max(W, H);
  var P = function(p){ return [(p[0] - ext[0]) * k, (ext[3] - p[1]) * k]; };
  var inExt = function(p){ return p[0] > ext[0] - W && p[0] < ext[2] + W && p[1] > ext[1] - H && p[1] < ext[3] + H; };
  var fills = w.fills.filter(function(f){ return f.subs.some(function(s){ return inExt(s[0]); }); })
    .map(function(f){ return { c:f.c, rgb:f.rgb, lay:f.lay, solid:f.solid, pat:f.pat, subs:f.subs.map(function(s){ return s.map(P); }) }; });
  var strokes = []; w.strokes.forEach(function(s){ var p = s.subs[0]; if (!inExt(p[0]) && !inExt(p[p.length-1])) return;
    strokes.push({ c:s.c, k:s.k, lay:s.lay, w:s.w, sw:1, subs:[p.map(P)] }); });
  var closed = {}; Object.keys(w.closed).forEach(function(ln){ closed[ln] = w.closed[ln].map(function(r){ return r.map(P); }); });
  var texts = w.texts.filter(function(t){ return inExt(t.p); }).map(function(t){ return { p:P(t.p), h:t.h * k, r:t.r, t:t.t, c:t.c, mt:t.mt, att:t.att, ax:t.ax, ay:t.ay, lay:t.lay }; });
  return { prims:{ fills:fills, strokes:strokes, closed:closed, texts:texts, dwg:true, images:0, paths:strokes.length + fills.length, ops:0 },
           ext:ext, k:k, w:Math.round(W * k), h:Math.round(H * k) };
}

// Code de zone d'après le nom du calque (« zone UAa1 », « ZONE Uia », « zoneUVa »…)
function _pauDwgLayerCode(ln){
  var s = String(ln || '').replace(/^\s*zone[\s_-]*/i, '').trim();
  if (!/^[UN][A-Za-z]{0,3}\d{0,2}[a-z]?$/.test(s) || s.length < 2) return null;
  var up = s.toUpperCase(), hit = null;
  if (typeof PAU_PALETTE_CONNUE !== 'undefined') PAU_PALETTE_CONNUE.forEach(function(p){ if (!hit && p[1].toUpperCase() === up) hit = p; });
  return hit ? { code:hit[1], libelle:hit[2] } : { code:s.charAt(0).toUpperCase() + s.slice(1), libelle:'' };
}
// Textes utiles sur la carte : sans le carroyage, les cotes de nivellement, la légende ni le cartouche
function _pauDwgTexteOk(t){
  return !!t.t && !/coord|cot[ée]|courbe|cartouche|l[ée]gende|cadre|remarq/i.test(t.lay || '') && !/^-?\d+[.,]\d+$/.test(t.t);
}
function _pauDwgStats(prims){
  var g = {};
  prims.fills.forEach(function(f){ var o = g[f.c] || (g[f.c] = { c:f.c, rgb:f.rgb, lay:f.lay, area:0, n:0, solid:0 });
    f.subs.forEach(function(s){ if (s.length >= 3){ o.area += Math.abs(_pauArea(s)); o.n++; } }); if (f.solid) o.solid++; });
  var total = Object.keys(g).reduce(function(t, c){ return t + g[c].area; }, 0) || 1, zn = 0;
  var colors = Object.keys(g).map(function(k){ return g[k]; }).filter(function(o){ return o.area / total > 0.0002; }).sort(function(a, b){ return b.area - a.area; }).map(function(o){
    var lc = _pauDwgLayerCode(o.lay), code = lc ? lc.code : '', lib = lc ? lc.libelle : '', connu = !!lc;
    var zoneName = /zone|^z[\s_-]/i.test(o.lay), fond = /fond/i.test(o.lay);
    if (!code && typeof PAU_PALETTE_CONNUE !== 'undefined'){
      var nm = o.lay.toLowerCase().replace(/^zone\s*/, '').replace(/\s*fond$/, '');
      PAU_PALETTE_CONNUE.forEach(function(p){ if (!code && nm.length > 3 && p[2].toLowerCase().indexOf(nm) >= 0){ code = p[1]; lib = p[2]; } });
    }
    if (!code) code = 'Z' + (++zn);
    return { c:o.c, hex:_pauHex(o.rgb), lay:o.lay, part:o.area / total, n:o.n, code:code, libelle:lib || '', include:(connu || zoneName) && !fond, connu:connu };
  });
  // Traits regroupés par calque
  var by = {};
  prims.strokes.forEach(function(s){ var o = by[s.k] || (by[s.k] = { k:s.k, c:s.c, hex:_pauHex(s.c), w:s.lay, lbl:'calque « ' + s.lay + ' »', n:0, long:0 });
    s.subs.forEach(function(p){ o.n++; var L = 0; for (var i = 1; i < p.length; i++) L += Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]); if (L > 40) o.long++; }); });
  var wl = Object.keys(by).map(function(k){ return by[k]; }).sort(function(a, b){ return b.n - a.n; });
  // Voirie projetée : alignements des voies, souvent sur un calque « limite de lotissement »
  var voirie = wl.filter(function(o){ return /voirie|alignement|trac[ée]|projet|lotiss?em/i.test(o.w) && !/text|image/i.test(o.w); }).sort(function(a, b){ return b.long - a.long; })[0];
  // Voies du fond : les routes d'abord (les pistes du relevé topo sont trop nombreuses pour caler à l'œil)
  var vPri = function(o){ return /route|rue|voie/i.test(o.w) ? 0 : /chemin|piste/i.test(o.w) ? 1 : 2; };
  var voies = wl.filter(function(o){ return o !== voirie && /voie|route|chemin|piste|rue|topo|fond/i.test(o.w) && !/text/i.test(o.w) && o.long >= 5; }).sort(function(a, b){ return vPri(a) - vPri(b) || b.long - a.long; })[0] ||
    wl.filter(function(o){ return o !== voirie; }).sort(function(a, b){ return b.long - a.long; })[0];
  // Périmètres possibles : plus grande polyligne fermée de chaque calque au nom évocateur
  var perims = Object.keys(prims.closed).map(function(ln){
    var best = null, ba = 0; prims.closed[ln].forEach(function(r){ var a = Math.abs(_pauArea(r)); if (a > ba){ ba = a; best = r; } });
    return { lay:ln, ring:best, area:ba };
  }).filter(function(p){ return p.ring && p.area > total * 0.1 && /p[ée]rim|limit/i.test(p.lay); });
  // Part de la surface des zones retenues située dans chaque périmètre : le meilleur couvre tout, au plus juste
  var zk = {}; colors.forEach(function(c){ if (c.include) zk[c.c] = 1; });
  var zr = []; prims.fills.forEach(function(f){ if (zk[f.c]) f.subs.forEach(function(s){ if (s.length >= 3){ var b = _pauBBox(s); zr.push({ x:(b[0]+b[2])/2, y:(b[1]+b[3])/2, a:Math.abs(_pauArea(s)) }); } }); });
  var za = zr.reduce(function(t, r){ return t + r.a; }, 0) || 1;
  perims.forEach(function(p){ p.cover = zr.reduce(function(t, r){ return t + (_pauInRing(p.ring, r.x, r.y) ? r.a : 0); }, 0) / za; });
  perims.sort(function(a, b){ return (Math.round(b.cover * 20) - Math.round(a.cover * 20)) || (/p[ée]rim/i.test(b.lay) - /p[ée]rim/i.test(a.lay)) || a.area - b.area; });
  if (perims.length && perims[0].cover < 0.6) perims.forEach(function(p){ p.weak = true; });
  return { colors:colors, widths:wl, voirieW:voirie ? voirie.k : null, voiesW:voies ? voies.k : null,
           perims:perims.map(function(p){ return { k:'L:' + p.lay, lay:p.lay, cover:p.cover }; }), perimColor:perims.length && !perims[0].weak ? 'L:' + perims[0].lay : '',
           textN:prims.texts.filter(_pauDwgTexteOk).length, vector:prims.fills.length > 0 || prims.strokes.length > 0, dwg:true };
}

// ── Rendu du plan (fond pour le calage) ──
function _pauDwgRender(prims, w, h){
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  var dark = function(rgb){ var v = _pauRgb(rgb); return (v[0] + v[1] + v[2] > 690) ? '0,0,0' : rgb; };
  prims.fills.forEach(function(f){
    g.beginPath(); f.subs.forEach(function(s){ g.moveTo(s[0][0], s[0][1]); for (var i = 1; i < s.length; i++) g.lineTo(s[i][0], s[i][1]); g.closePath(); });
    g.fillStyle = 'rgba(' + f.rgb + ',' + (f.solid ? 1 : 0.75) + ')'; g.fill('evenodd');
  });
  g.lineWidth = 1; g.lineJoin = 'round';
  var byC = {}; prims.strokes.forEach(function(s){ (byC[s.c] || (byC[s.c] = [])).push(s.subs[0]); });
  Object.keys(byC).forEach(function(c){ g.beginPath();
    byC[c].forEach(function(p){ g.moveTo(p[0][0], p[0][1]); for (var i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]); });
    g.strokeStyle = 'rgb(' + dark(c) + ')'; g.stroke(); });
  g.textBaseline = 'alphabetic';
  prims.texts.forEach(function(t){ if (t.h < 4) return;
    g.save(); g.translate(t.p[0], t.p[1]); g.rotate(-t.r); g.font = Math.round(t.h) + 'px Arial, sans-serif'; g.fillStyle = 'rgb(' + dark(t.c) + ')';
    if (t.mt){ var col = (t.att - 1) % 3, row = Math.floor((t.att - 1) / 3); g.textAlign = ['left', 'center', 'right'][col]; g.textBaseline = ['top', 'middle', 'bottom'][row]; }
    g.fillText(t.t, 0, 0); g.restore(); });
  return c;
}


// ════════════════════════════════════════════════════════════════════
//  Fonctions exportées (site AAJ)
// ════════════════════════════════════════════════════════════════════

export interface PauPlanRaster {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

/** Copie réduite (fond blanc) d'une image ou d'un bitmap. */
export function pauCanvasFrom(source: CanvasImageSource, sw: number, sh: number, max = PAU_IMG_MAX): PauPlanRaster {
  var k = Math.min(1, max / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k);
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(source, 0, 0, w, h);
  return { canvas:c, w:w, h:h };
}

export function pauCanvasToBlob(c: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  return new Promise(function(res, rej){
    c.toBlob(function(b){ b ? res(b) : rej(new Error('Conversion de l’image impossible')); }, 'image/jpeg', quality);
  });
}

export async function pauRasterImage(blob: Blob): Promise<PauPlanRaster> {
  var bmp = await createImageBitmap(blob);
  var r = pauCanvasFrom(bmp, bmp.width, bmp.height);
  bmp.close && bmp.close();
  return r;
}

var _pdfjsP = null;
function _pdfjs(){
  if (!_pdfjsP) _pdfjsP = (async function(){
    var pdfjs = await import('pdfjs-dist');
    var worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    return pdfjs;
  })().catch(function(e){ _pdfjsP = null; throw e; });
  return _pdfjsP;
}

export async function pauOpenPdf(file: File) {
  var pdfjs = await _pdfjs();
  var doc = await pdfjs.getDocument({ data:new Uint8Array(await file.arrayBuffer()) }).promise;
  return { pdfjs:pdfjs, doc:doc, pages:doc.numPages };
}

/** Rendu d'une page de PDF + tracés vectoriels (zones reconnaissables si PDF vectoriel). */
export async function pauReadPdfPage(pdf, n: number, prog: (m: string) => void) {
  var page = await pdf.doc.getPage(n);
  var v1 = page.getViewport({ scale:1 }), sc = Math.min(12, PAU_IMG_MAX / Math.max(v1.width, v1.height));
  var vp = page.getViewport({ scale:sc });
  prog('Lecture des tracés du PDF (jusqu’à une minute pour un grand plan)…');
  var prims = null, stats = null;
  try {
    prims = await _pauPdfPrimitives(pdf.pdfjs, page, vp);
    stats = _pauVectorStats(prims);
    if (!stats.vector) prims = null;
  } catch (e) { console.warn('[PAU] tracés PDF', e); prims = null; }
  prog(prims ? 'Rendu du plan…' : 'PDF non vectoriel : rendu en image…');
  await _pauTick();
  var c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas:c, canvasContext:g, viewport:vp, intent:'print' }).promise;
  return { raster:{ canvas:c, w:c.width, h:c.height }, prims:prims, stats:prims ? stats : null };
}

var PAU_LIBREDWG = 'https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.11/';
var _pauDwgLibP = null;
function _pauDwgLib(){
  if (!_pauDwgLibP) _pauDwgLibP = import(/* @vite-ignore */ PAU_LIBREDWG + 'dist/libredwg-web.js').then(function(m){
    return m.LibreDwg.create(PAU_LIBREDWG + 'wasm').then(function(lib){ return { lib:lib, T:m.Dwg_File_Type }; });
  }).catch(function(e){ _pauDwgLibP = null; throw new Error('Lecteur DWG indisponible (' + (e.message || e) + ')'); });
  return _pauDwgLibP;
}

/** Lecture complète d'un DWG / DXF : rendu, primitives, statistiques, hypothèses de géoréférencement. */
export async function pauReadDwg(file: File, prog: (m: string) => void, ref?: [number, number]) {
  var isDxf = /\.dxf$/i.test(file.name);
  prog('Chargement du lecteur DWG (une seule fois, ≈ 8 Mo)…');
  var L = await _pauDwgLib();
  prog('Lecture du ' + (isDxf ? 'DXF' : 'DWG') + '…');
  var buf = await file.arrayBuffer();
  await _pauTick();
  var data;
  try { data = L.lib.dwg_read_data(buf, isDxf ? L.T.DXF : L.T.DWG); }
  catch (e) { throw new Error('Fichier illisible (' + (e.message || e) + '). Enregistrez-le en DWG 2018 ou en DXF depuis AutoCAD et réessayez.'); }
  if (!data) throw new Error('Fichier illisible. Enregistrez-le en DWG 2018 ou en DXF depuis AutoCAD et réessayez.');
  var db = L.lib.convert(data); try { L.lib.dwg_free(data); } catch (e) {}
  prog('Analyse des calques et des hachures…');
  await _pauTick();
  var w = _pauDwgPrims(db), px = _pauDwgToPx(w, PAU_IMG_MAX), stats = _pauDwgStats(px.prims);
  if (!px.prims.fills.length && !px.prims.strokes.length) throw new Error('Aucune entité lisible dans l’espace objet du dessin');
  var r = ref || [10.86, 33.8];
  var cx = (px.ext[0] + px.ext[2]) / 2, cy = (px.ext[1] + px.ext[3]) / 2;
  var georef = _pauDwgGeorefGuess(cx, cy, r).map(function(gs){
    var pts = [];
    [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.5, 0.5]].forEach(function(f){
      var X = px.ext[0] + f[0] * (px.ext[2] - px.ext[0]), Y = px.ext[1] + f[1] * (px.ext[3] - px.ext[1]);
      var ll = _pauLccToWgs(gs.crs, X + gs.ox, Y);
      pts.push({ px:[+((X - px.ext[0]) * px.k).toFixed(2), +((px.ext[3] - Y) * px.k).toFixed(2)], ll:[+ll[1].toFixed(7), +ll[0].toFixed(7)] });
    });
    return { id:gs.id, nom:gs.nom, points:pts };
  });
  prog('Rendu du plan…');
  await _pauTick();
  var c = _pauDwgRender(px.prims, px.w, px.h);
  return { raster:{ canvas:c, w:px.w, h:px.h }, prims:px.prims, stats:stats, georef:georef };
}

export interface PauVectorColor {
  c: string;
  hex: string;
  part: number;
  n: number;
  code: string;
  libelle: string;
  include: boolean;
  connu: boolean;
  lay?: string;
}

/** Extraction des couches (GeoJSON en [lng, lat]) une fois le plan calé. */
export function pauVectorExtract(prims, opts, fit, prog?: (m: string) => void): Promise<{ zones: any; textes: any; voirie: any; stats: Record<string, number> }> {
  return _pauVectorExtract(prims, opts, fit, prog);
}

/** Couleur « r,g,b » -> #rrggbb */
export const pauRgbHex = _pauHex;

/** Vignette d'une page de PDF (data URL), pour choisir la page du plan. */
export async function pauPdfThumb(pdf, n: number, max = 220): Promise<string> {
  var page = await pdf.doc.getPage(n);
  var v1 = page.getViewport({ scale:1 }), vp = page.getViewport({ scale:max / Math.max(v1.width, v1.height) });
  var c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas:c, canvasContext:g, viewport:vp }).promise;
  return c.toDataURL('image/jpeg', 0.7);
}
