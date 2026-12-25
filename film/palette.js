// One colour per role, everywhere in the film and the explorer. Loss is never shown by colour alone: shape, gaps and motion carry it too.
export const C = {
  signal: '#ffc82e', signalHot: '#fff2b8',                                   // the electrical message: always this gold, nothing else uses it
  nerve: '#19cfc3', nerveDeep: '#0a5fb8', nerveTip: '#59f0c8',               // our lower motor neuron
  neighbour: '#a26bff', neighbourDeep: '#4b2bd6',                           // the surviving neighbour that rescues fibres
  upper: '#ff5fa2', upperDeep: '#b3206f',                                    // upper motor neuron
  myelin: '#fff0d6', myelinSheen: '#c9b6ff', schwann: '#ff9e6d',
  ach: '#a8ff4f', vesicle: '#d9ff9c', receptor: '#3f6bff', receptorOpen: '#7fe9ff',
  muscle: '#ff4a55', muscleDeep: '#a3123f', muscleBand: '#ffb09a', tendon: '#ffeede', capillary: '#ff7a3d',
  nucleus: '#6a48ff', nucleolus: '#ff4fc3', nissl: '#2f8fe0', er: '#4fb7ff', golgi: '#ffd1f0', mito: '#ff7a2f', mitoDeep: '#c22d4e',
  tubule: '#8fd8ff', kinesin: '#ff5fc8', dynein: '#ffa03c', cargoGreen: '#9be564', cargoPink: '#ff8fd0', cargoBlue: '#58a6ff',
  tdp: '#5fd0ff', clump: '#ff3b1f', clumpDark: '#6b0f2a', ros: '#ff8f3f', sick: '#8d86a6', sickDeep: '#4b4668',
  astro: '#3fcf7f', microglia: '#7fe3b0', microgliaHot: '#ffb13d', synapseIn: '#ff8ad1', synapseInhib: '#7aa8ff',
  greyMatter: '#ff7f93', whiteMatter: '#ffe3b0', bone: '#fff1d8', disc: '#7fc8ff', dura: '#c79bff', blood: '#ff3d5a',
  skin: '#ffb38a', skinRim: '#ffe0b8', brain: '#ff9db0', text: '#ffffff', accent: '#ffd166',
};
/** Backdrop, fog and light for each level of the dive. Each level is its own colour world. Spread into a scene's env. */
export const WORLD = {
  body: { bgTop: '#221a78', bgMid: '#c23c86', bgBot: '#ffab5e', bgGlow: '#ffdf9e', bgGlowDir: [0.25, -0.05, -1], bgGlowSize: 5, bgGlowAmt: 0.55, bgClouds: 0.22, fogColor: '#c23c86', keyColor: '#ffe6c4', rimAColor: '#5ad7ff', rimBColor: '#ff6fb1', sky: '#8f8bff', ground: '#ff9a62', aoTint: '#7a1f5a' },
  path: { bgTop: '#070b3a', bgMid: '#1b2a94', bgBot: '#7a2bb5', bgGlow: '#ff6fb0', bgGlowDir: [-0.2, 0.2, -1], bgGlowSize: 4, bgGlowAmt: 0.35, bgClouds: 0.35, fogColor: '#1b2a94', keyColor: '#e4e2ff', rimAColor: '#46e0ff', rimBColor: '#ff5fb8', sky: '#6f8bff', ground: '#a24dff', aoTint: '#1b1560' },
  cord: { bgTop: '#04264f', bgMid: '#0b6b8f', bgBot: '#12b5a0', bgGlow: '#b7ffe0', bgGlowDir: [0.3, 0.4, -1], bgGlowSize: 6, bgGlowAmt: 0.35, bgClouds: 0.3, fogColor: '#0b6b8f', keyColor: '#fff2d8', rimAColor: '#6ff0ff', rimBColor: '#ff86b8', sky: '#86d8ff', ground: '#3fd0a8', aoTint: '#4a1450' },
  neuron: { bgTop: '#3a0f6e', bgMid: '#c22a7e', bgBot: '#ff8a4a', bgGlow: '#ffcf8a', bgGlowDir: [-0.4, 0.1, -1], bgGlowSize: 5, bgGlowAmt: 0.5, bgClouds: 0.4, fogColor: '#a8267c', keyColor: '#fff0d8', rimAColor: '#ffd07a', rimBColor: '#ff62c0', sky: '#c89bff', ground: '#ff8a5c', aoTint: '#1a2a7a' },
  axon: { bgTop: '#0b2f8f', bgMid: '#1f7fd6', bgBot: '#58e0c0', bgGlow: '#ffe6a8', bgGlowDir: [1, 0.1, -0.4], bgGlowSize: 5, bgGlowAmt: 0.5, bgClouds: 0.3, fogColor: '#2a86d8', keyColor: '#fff4da', rimAColor: '#ffd6f2', rimBColor: '#7affd8', sky: '#a8d8ff', ground: '#6fe0c8', aoTint: '#2a2a8a' },
  axonInside: { bgTop: '#1a1266', bgMid: '#3f3ad0', bgBot: '#12a3b8', bgGlow: '#9ff5ff', bgGlowDir: [1, 0, 0], bgGlowSize: 6, bgGlowAmt: 0.6, bgClouds: 0.35, fogColor: '#3340c8', keyColor: '#fff0e0', rimAColor: '#7af0ff', rimBColor: '#ff7ad0', sky: '#a0b0ff', ground: '#40c8d0', aoTint: '#241470' },
  junction: { bgTop: '#2a0a66', bgMid: '#7b1fb8', bgBot: '#ff4f9a', bgGlow: '#ffb0e0', bgGlowDir: [0.2, 0.5, -1], bgGlowSize: 5, bgGlowAmt: 0.4, bgClouds: 0.35, fogColor: '#7b1fb8', keyColor: '#fff0e6', rimAColor: '#5fe8ff', rimBColor: '#ff9a5f', sky: '#c0a0ff', ground: '#ff6f9f', aoTint: '#3a0a5a' },
  muscle: { bgTop: '#3b0b4f', bgMid: '#8f1d63', bgBot: '#ff8f6b', bgGlow: '#ffc79a', bgGlowDir: [-0.3, 0.2, -1], bgGlowSize: 5, bgGlowAmt: 0.45, bgClouds: 0.3, fogColor: '#8f1d63', keyColor: '#fff0dc', rimAColor: '#66e6ff', rimBColor: '#ff7ab0', sky: '#d08aff', ground: '#ff8a70', aoTint: '#4a0a3a' },
  // ALS: still colourful, but the warmth drains and the air turns to cold petrol and bruised violet with a low ember light.
  ill: { bgTop: '#0f1638', bgMid: '#2b3a6e', bgBot: '#6a3f78', bgGlow: '#ff7a4a', bgGlowDir: [0.4, -0.3, -1], bgGlowSize: 7, bgGlowAmt: 0.3, bgClouds: 0.45, fogColor: '#2b3a6e', keyColor: '#e6e8ff', rimAColor: '#6fb0e0', rimBColor: '#e0688a', sky: '#7f90d0', ground: '#7a5088', aoTint: '#1a1440' },
  dawn: { bgTop: '#14226e', bgMid: '#7a4fc0', bgBot: '#ffc27a', bgGlow: '#fff0c0', bgGlowDir: [0.1, -0.12, -1], bgGlowSize: 4, bgGlowAmt: 0.7, bgClouds: 0.25, fogColor: '#7a4fc0', keyColor: '#ffeccc', rimAColor: '#7fe0ff', rimBColor: '#ff9ac0', sky: '#a8a8ff', ground: '#ffb07a', aoTint: '#4a1f6a' },
};
import { rgb, lerp } from '../engine/math.js';
/** Blend two worlds (or any two env objects) by k. Colours blend in linear light. */
export function mixWorld(a, b, k) { const o = {}; for (const n in a) { const x = a[n], y = b[n] ?? x; o[n] = typeof x === 'number' ? lerp(x, y, k) : typeof x === 'string' || typeof y === 'string' ? rgb(x).map((v, i) => lerp(v, rgb(y)[i], k)) : x.map((v, i) => lerp(v, y[i], k)); } return o; }
