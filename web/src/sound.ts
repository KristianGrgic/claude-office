let audio: AudioContext | undefined

/** Plays short tones one after the other. Browsers allow sound only after the user has clicked in the page. */
export function beep(frequencies = [660, 880], seconds = 0.15) {
  audio ??= new AudioContext()
  for (const [index, frequency] of frequencies.entries()) {
    const oscillator = audio.createOscillator()
    const gain = audio.createGain()
    const start = audio.currentTime + index * (seconds + 0.01)
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.15, start)
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start(start)
    oscillator.stop(start + seconds)
  }
}
