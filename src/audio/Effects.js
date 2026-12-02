/**
 * Effects — Factory for audio effect nodes.
 * Each returns { input, output, setMix(0-1), setParam(0-1), destroy() }
 */
export class Effects {
  static create(ctx, type) {
    const m = {
      'reverb': Effects.reverb,
      'delay': Effects.delay,
      'filter-lp': (c) => Effects.filter(c, 'lowpass'),
      'filter-hp': (c) => Effects.filter(c, 'highpass'),
      'flanger': Effects.flanger,
      'phaser': Effects.phaser,
      'bitcrusher': Effects.bitcrusher,
      'echo': Effects.echo,
    };
    return (m[type] || Effects.pass)(ctx);
  }

  static pass(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    i.connect(o);
    return { input: i, output: o, setMix(){}, setParam(){}, destroy(){ try{i.disconnect()}catch(e){} } };
  }

  static reverb(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const conv = ctx.createConvolver();
    const makeIR = (decay) => {
      const len = ctx.sampleRate * decay;
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let j = 0; j < len; j++) d[j] = (Math.random()*2-1)*Math.pow(1-j/len,2.5); }
      return buf;
    };
    conv.buffer = makeIR(2.5);
    dry.gain.value = 1; wet.gain.value = 0;
    i.connect(dry); i.connect(conv); conv.connect(wet); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){ conv.buffer = makeIR(0.5+v*4); },
      destroy(){ try{i.disconnect();dry.disconnect();wet.disconnect();conv.disconnect();}catch(e){} }
    };
  }

  static delay(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const del = ctx.createDelay(2), fb = ctx.createGain();
    del.delayTime.value = 0.375; fb.gain.value = 0.4; dry.gain.value = 1; wet.gain.value = 0;
    i.connect(dry); i.connect(del); del.connect(fb); fb.connect(del); del.connect(wet); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){ del.delayTime.setTargetAtTime(0.05+v*0.95,ctx.currentTime,0.02); fb.gain.setTargetAtTime(0.2+v*0.6,ctx.currentTime,0.02); },
      destroy(){ try{i.disconnect();dry.disconnect();wet.disconnect();del.disconnect();fb.disconnect();}catch(e){} }
    };
  }

  static filter(ctx, type) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = type==='lowpass'?20000:20; f.Q.value = 1;
    dry.gain.value = 1; wet.gain.value = 0;
    i.connect(dry); i.connect(f); f.connect(wet); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){
        const freq = type==='lowpass' ? 20000*v**2+20 : 20000*(1-v)**2+20;
        f.frequency.setTargetAtTime(Math.min(freq,20000),ctx.currentTime,0.02);
        f.Q.setTargetAtTime(0.5+v*12,ctx.currentTime,0.02);
      },
      destroy(){ try{i.disconnect();dry.disconnect();wet.disconnect();f.disconnect();}catch(e){} }
    };
  }

  static flanger(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const del = ctx.createDelay(0.02), lfo = ctx.createOscillator(), lg = ctx.createGain(), fb = ctx.createGain();
    del.delayTime.value = 0.005; lfo.frequency.value = 0.5; lg.gain.value = 0.003; fb.gain.value = 0.5;
    dry.gain.value = 1; wet.gain.value = 0;
    lfo.connect(lg); lg.connect(del.delayTime); lfo.start();
    i.connect(dry); i.connect(del); del.connect(fb); fb.connect(del); del.connect(wet); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){ lfo.frequency.setTargetAtTime(0.1+v*5,ctx.currentTime,0.02); lg.gain.setTargetAtTime(0.001+v*0.005,ctx.currentTime,0.02); fb.gain.setTargetAtTime(0.3+v*0.6,ctx.currentTime,0.02); },
      destroy(){ try{lfo.stop();i.disconnect();dry.disconnect();wet.disconnect();del.disconnect();fb.disconnect();lfo.disconnect();lg.disconnect();}catch(e){} }
    };
  }

  static phaser(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.3;
    const filters = [], lgs = [];
    let prev = i;
    for (let s = 0; s < 4; s++) {
      const f = ctx.createBiquadFilter(); f.type='allpass'; f.frequency.value=1000+s*500; f.Q.value=0.5;
      const lg = ctx.createGain(); lg.gain.value=500; lfo.connect(lg); lg.connect(f.frequency);
      prev.connect(f); prev = f; filters.push(f); lgs.push(lg);
    }
    lfo.start(); dry.gain.value=1; wet.gain.value=0;
    i.connect(dry); prev.connect(wet); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){ lfo.frequency.setTargetAtTime(0.1+v*4,ctx.currentTime,0.02); filters.forEach((f,idx)=>f.frequency.setTargetAtTime(200+v*3000+idx*400,ctx.currentTime,0.02)); },
      destroy(){ try{lfo.stop();i.disconnect();dry.disconnect();wet.disconnect();filters.forEach(f=>f.disconnect());lfo.disconnect();lgs.forEach(g=>g.disconnect());}catch(e){} }
    };
  }

  static bitcrusher(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const ws = ctx.createWaveShaper();
    const setCurve = (bits) => { const steps=2**bits; const c=new Float32Array(65536); for(let j=0;j<c.length;j++){const x=(j/c.length)*2-1;c[j]=Math.round(x*steps)/steps;} ws.curve=c; };
    setCurve(8); ws.oversample='none'; dry.gain.value=1; wet.gain.value=0;
    i.connect(dry); i.connect(ws); ws.connect(wet); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){ setCurve(Math.max(1,Math.floor(16-v*14))); },
      destroy(){ try{i.disconnect();dry.disconnect();wet.disconnect();ws.disconnect();}catch(e){} }
    };
  }

  static echo(ctx) {
    const i = ctx.createGain(), o = ctx.createGain();
    const dry = ctx.createGain(), wet = ctx.createGain();
    const taps = [0.25,0.5,0.75];
    const dels = taps.map(t=>{ const d=ctx.createDelay(2); d.delayTime.value=t; return d; });
    const gains = taps.map((_,idx)=>{ const g=ctx.createGain(); g.gain.value=0.6/(idx+1); return g; });
    dry.gain.value=1; wet.gain.value=0;
    i.connect(dry); dels.forEach((d,idx)=>{ i.connect(d); d.connect(gains[idx]); gains[idx].connect(wet); }); dry.connect(o); wet.connect(o);
    return { input:i, output:o,
      setMix(v){ dry.gain.setTargetAtTime(1-v,ctx.currentTime,0.02); wet.gain.setTargetAtTime(v,ctx.currentTime,0.02); },
      setParam(v){ const base=0.05+v*0.7; dels.forEach((d,idx)=>d.delayTime.setTargetAtTime(base*(idx+1),ctx.currentTime,0.02)); gains.forEach((g,idx)=>g.gain.setTargetAtTime((0.7-v*0.3)/(idx+1),ctx.currentTime,0.02)); },
      destroy(){ try{i.disconnect();dry.disconnect();wet.disconnect();dels.forEach(d=>d.disconnect());gains.forEach(g=>g.disconnect());}catch(e){} }
    };
  }
}
