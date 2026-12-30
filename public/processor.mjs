// Mono G.711 μ-law quantization, sampled at 16 kHz for wideband speech.
export const RATE = 16000
export const SAMPLES = RATE / 10

function encode(sample) {
  const value = Math.min(32635, Math.round(Math.abs(sample) * 32768)) + 132
  const exponent = 24 - Math.clz32(value)
  const mantissa = (value >> (exponent + 3)) & 15
  return ~((sample < 0 ? 128 : 0) | (exponent << 4) | mantissa) & 255
}

export function createEncoder(rate, emit) {
  let frame = new Uint8Array(SAMPLES)
  let index = 0
  let total = 0
  let remaining = rate

  // Integrate partial samples across block boundaries, including 44.1 kHz input.
  return samples => {
    for (const sample of samples) {
      let duration = RATE
      while (duration) {
        const weight = Math.min(remaining, duration)
        total += sample * weight
        duration -= weight
        remaining -= weight
        if (!remaining) {
          frame[index++] = encode(total / rate)
          total = 0
          remaining = rate
          if (index === SAMPLES) {
            emit(frame)
            frame = new Uint8Array(SAMPLES)
            index = 0
          }
        }
      }
    }
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('earshot-mix', class extends AudioWorkletProcessor {
    constructor() {
      super()
      this.push = createEncoder(sampleRate, frame => this.port.postMessage(frame, [frame.buffer]))
      this.port.onmessage = () => {
        this.push = null
        this.port.close()
      }
    }
    process([input], [output]) {
      if (!this.push) return false
      // Output stays silent, including when the local microphone is in the mix.
      this.push(input[0] || output[0])
      return true
    }
  })
}
