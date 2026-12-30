// Collects microphone samples in blocks of about a tenth of a second.
class Recorder extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(2048); this.at = 0 }
  process([input]) {
    const samples = input?.[0]
    if (samples) for (const v of samples) {
      this.block[this.at++] = v
      if (this.at === this.block.length) { this.port.postMessage(this.block.slice()); this.at = 0 }
    }
    return true
  }
}
registerProcessor('recorder', Recorder)
