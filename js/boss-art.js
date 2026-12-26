// Sprites procedurais em uma grade de 192 × 112 pixels. Só desenha a arena visível.
const BossArt = (() => {
  const colors = {
    inteligencia: ["#ff254b", "#ff864e"], forca: ["#ff521d", "#ffc241"],
    magia: ["#9b4dff", "#62ecff"], carisma: ["#ff388b", "#ffd6dc"],
    masculinidade: ["#00dfc7", "#bbff68"],
  };

  function draw(ctx, key, time, phase=1) {
    const [neon, hot] = phase===3 ? ["#ff123b","#fff3aa"] :
      phase===2 ? [colors[key][0],"#ff713d"] : colors[key];
    if (phase>1) time*=phase===3 ? 1.65 : 1.3;
    const { sin, cos, round, PI } = Math;
    const black = "#070519", deep = "#201632", mid = "#483865", rim = "#948bb9", lit = "#fff9ee";
    const box = (x,y,w,h,c) => {
      ctx.fillStyle = c;
      ctx.fillRect(round(x),round(y),w,h);
    };
    function line(x,y,u,v,c,r=1) {
      const len = Math.max(1,Math.abs(x-u),Math.abs(y-v));
      for (let n=0; n<=len; n++) box(x+(u-x)*n/len,y+(v-y)*n/len,r,r,c);
    }
    function glow(x,y,r,c) {
      const g = ctx.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,c);
      g.addColorStop(1,c.slice(0,7)+"00");
      box(x-r,y-r,r*2,r*2,g);
    }
    // Sombras, antenas e janelas da cidade ao fundo.
    box(0,0,192,112,black);
    glow(96,61,102,neon+"92");
    for (let i=0; i<32; i++) {
      const x=i*7, y=32+(i*47)%53;
      box(x,y,8,95,deep);
      box(x+2,y-9,1,9,deep);
      box(x+2,y-10,1,1,neon);
      for (let j=0; j<8; j++) box(x+1,y+3+j*4,4,1,(i+j)%4 ? mid : neon);
      box(x-2,y+21,10,75,black);
    }
    for (let i=0; i<68; i++) {
      box((i*137)%192,((i*41+time*(12+i%4*11))%122)-10,1,i%7 ? 2 : 7,neon+"70");
    }
    // Anel de mira contrarrotativo.
    for (let j=0;j<2;j++) {
      const r = 44+j*6;
      for (let i=0;i<256;i++) {
        if (j ? i%3 : i%32<6) continue;
        const a=i*PI/128+(j ? -1 : 1)*time*.24;
        box(96+r*cos(a),53+r*sin(a),j?1:2,j?1:2,i%32<11?hot:neon+"99");
      }
    }
    const bob = round(2.3*sin(time*2));
    ctx.save();
    ctx.translate(96,53+bob);
    // Desenha as duas metades da armadura com a mesma silhueta.
    function mirror(fn) {
      for (const side of [1,-1]) {
        ctx.save();
        ctx.scale(side,1);
        fn(side);
        ctx.restore();
      }
    }
    function plate(points,c) {
      ctx.beginPath();
      for (const [x,y] of points) ctx.lineTo(x,y);
      ctx.closePath();
      ctx.fillStyle=c;
      ctx.fill();
    }
    mirror(side=>{
      // Cabos articulados. A onda se propaga da carapaça até a ponta.
      for (let i=0;i<4;i++) {
        let x=10, y=4;
        for (let j=1;j<=34;j++) {
          const f=j/34;
          const u=10+f*(58-i*12)+f*7*sin(f*6+time*2+i*1.4+side);
          const v=4+f*(i*19-13)+f*16*sin(f*5+time*1.7+side+i);
          line(x,y,u,v,black,6);
          line(x+1,y+1,u+1,v+1,mid,3);
          line(x+2,y+1,u+2,v+1,j%5===0?black:neon);
          if ((j+Math.floor(time*13))%17===0) box(u,v,5,4,hot);
          x=u; y=v;
        }
        box(x+1,y+1,4,4,lit);
        glow(x+3,y+3,8,neon+"aa");
      }
      plate([[0,4],[22,7],[43,17],[54,42],[36,32],[32,51],[0,36]],black);
      plate([[11,10],[43,18],[50,35],[38,24],[24,26],[13,35]],mid);
      plate([[18,10],[43,18],[28,17],[14,23]],rim);
      for(let i=0;i<3;i++) line(26+i*4,23+i,20+i*4,31+i,neon,2);
      // Silhueta característica de cada adversário.
      if (key==="inteligencia") {
        plate([[12,-12],[22,-34],[31,-27],[30,-17],[51,-34],[41,-6],[18,10]],black);
        plate([[23,-8],[46,-28],[38,-8],[20,7]],mid);
        line(28,-9,43,-24,neon,2);
        for(let i=0;i<3;i++) line(28+i*3,-6-i*2,28+i*3,1-i*2,black,2);
      } else if (key==="forca") {
        plate([[10,0],[39,-5],[54,-25],[55,0],[44,13],[15,15]],black);
        plate([[27,2],[41,-3],[51,-17],[48,1],[41,7],[28,8]],hot);
        box(16,-25,14,35,mid);
        box(20,-23,6,18,neon);
      } else if (key==="magia") {
        for(let j=0;j<4;j++) {
          const x=32+j*8, h=-38+j*8+round(sin(time*2+j)*3);
          plate([[x,h],[x+5,h+14],[x-2,h+29],[x-6,h+12]],black);
          plate([[x,h+3],[x+2,h+11],[x-2,h+22]],hot);
        }
      } else if (key==="carisma") {
        for(let j=0;j<4;j++) {
          const x=23+j*9,y=-39+j*11;
          plate([[14,6],[x,y],[x+9,y+10],[x+6,y+18]],black);
          plate([[14,6],[x,y+3],[x+5,y+10]],neon);
          line(x,y+3,x+4,y+8,lit);
        }
      } else {
        plate([[6,-18],[32,-45],[35,-18],[42,1],[21,-3]],black);
        plate([[17,-19],[30,-39],[29,-14]],mid);
        line(20,-21,28,-34,hot,2);
      }
      // Capacete, mandíbula e dutos.
      plate([[0,-32],[13,-29],[25,-16],[27,5],[17,17],[14,29],[0,39]],black);
      plate([[0,-28],[12,-25],[21,-16],[24,-5],[16,-11],[0,-15]],mid);
      plate([[0,-28],[11,-25],[17,-19],[5,-22],[0,-17]],rim);
      plate([[0,-13],[17,-10],[23,-4],[6,-6],[0,-1]],deep);
      plate([[24,0],[23,10],[11,19],[12,27],[4,32],[6,14]],mid);
      line(22,4,10,14,rim,2);
      line(17,14,15,23,neon,2);
      line(3,15,2,28,hot);
      for(let j=0;j<3;j++) box(19+j, -18+j*4,3,2,neon);
      if(key==="inteligencia") {
        // Circuitos luminosos do córtex.
        for(let j=0;j<3;j++){
          const x=2+j*5, y=-25+j*3;
          line(x,y,x+4,y+3,neon,2);
          line(x+4,y+3,x+2,y+7,neon,2);
          box(x,y,2,2,lit);
        }
      } else {
        plate([[2,1],[22,-6],[14,4],[5,6]],neon);
        line(5,3,16,-1,lit,2);
        glow(11,2,10,hot+"77");
        if (key==="masculinidade") plate([[10,12],[5,29],[15,16]],lit);
        if (key==="magia") line(2,-27,11,-15,hot,2);
        if (key==="carisma") line(8,6,11,18,hot,2);
      }
    });
    if (key==="inteligencia") {
      const iris=round(3*sin(time*1.8)), blink= time%4>3.86;
      for(let x=-20;x<=20;x++){
        const h=blink ? 1 : round(9*(1-(x/20)**2));
        box(x,-h,1,h*2+1,neon);
        if (h>2) box(x,-h+2,1,h*2-3,hot);
      }
      if(!blink) {
        box(iris-5,-6,11,13,black);
        box(iris-1,-5,3,11,lit);
        box(iris+2,-4,3,3,lit);
      }
      glow(0,0,24,neon+"64");
      if(time%4<.65) box(-38,-1,76,1,lit+"99");
    }
    if (phase>1) {
      glow(0,-3,phase===3?34:23,hot+"52");
      mirror(()=>{
        for(let k=0;k<phase;k++) {
          const y=-24+k*14;
          line(40,y,53,y-8,hot,2);
          line(53,y-8,58,y-19,neon,2);
        }
      });
    }
    ctx.restore();
    if (phase===3) for(let i=0;i<7;i++) {
      box((i*49+time*28)%200-12,(i*19+time*7)%112,8+i*3,1,neon+"99");
    }
    for(let j=0;j<16;j++) box((j*83)%192,112-((j*37+time*15)%112),1,2,j%3?hot:lit);
  }

  let frame;
  function stop() { cancelAnimationFrame(frame); }
  function play(canvas, key, still=false, phase=1) {
    stop();
    const ctx=canvas.getContext("2d");
    if (!ctx || !colors[key]) return;
    let previous=-100;
    const animate = ms => {
      if (ms-previous>=60) {
        draw(ctx,key,ms/1000,phase);
        previous=ms;
      }
      if (!still && !matchMedia("(prefers-reduced-motion: reduce)").matches) frame=requestAnimationFrame(animate);
    };
    animate(0);
  }
  return { play, stop, draw };
})();
