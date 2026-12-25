// Moved: ../cut-takes.js cuts every narration now. This file only keeps the old command working; it cuts the FIRST narration (this folder) and overwrites film/audio/takes/.
import cut from '../cut-takes.js';
export default c => cut({ ...c, job: { ...c.job, args: { voice: 'first', ...c.job.args } } });
