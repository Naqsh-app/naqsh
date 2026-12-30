import type { ReadingPath, Term } from '@shared/api'

export const simulation = `"""Simulate a temperature logger with a fictional sensor. No hardware needed."""

MV_PER_DEGREE_C = 10
OFFSET_MV = 0


def celsius(millivolts):
    return (millivolts - OFFSET_MV) / MV_PER_DEGREE_C


if __name__ == "__main__":
    # Each pair is a simulated reading and the temperature we expect.
    samples = [(0, 0), (250, 25), (255, 25.5)]
    for second, (mv, expected) in enumerate(samples):
        actual = celsius(mv)
        if actual != expected:
            raise ValueError(f"{mv} mV: expected {expected} C, got {actual} C")
        print(f"{second} s: {mv} mV = {actual:g} C")
`

// One page per step. The definition also gives the reader an exact line to highlight.
const pages = [
  {
    title: 'Convert millivolts to degrees Celsius',
    why: 'Use the sensor scale to work out why 250 mV means 25 C.',
    term: 'Sensor scale', meaning: 'The sensor scale tells you how much the voltage changes per degree.',
    lines: [
      'Our fictional sensor has a scale of 10 mV per degree C.',
      'Its offset is zero: at 0 C the sensor reads 0 mV.',
      '',
      'To find the temperature, divide the reading in millivolts by 10.',
      'For example, 250 mV contains 25 groups of 10 mV.',
      'So the temperature is 25 C.'
    ]
  },
  {
    title: 'Check the readings',
    why: 'Catch a wrong offset or a lost fraction before trusting the log.',
    term: 'Test case', meaning: 'A test case pairs an input with the result you expect.',
    lines: [
      'The logger simulates one reading per second. Check three cases:',
      '',
      '0 mV gives 0 C. A different result suggests an offset.',
      '250 mV gives 25 C. This checks the scale.',
      '255 mV gives 25.5 C. Whole-number division would lose half a degree.',
      '',
      'In project/convert.py, each pair is one test case.',
      'The loop stops if the conversion differs from the expected value.'
    ]
  }
]

export function examplePath(bookId: string): { path: ReadingPath; terms: Term[] } {
  const terms = pages.map(({ term, meaning }, i): Term => ({ term, meaning, state: 'new', place: { bookId, page: i + 1, quote: meaning } }))
  return { terms, path: {
    goal: 'Build a temperature logger', field: 'Electronics',
    summary: 'Convert simulated sensor readings to degrees Celsius. Check each result before printing it with the time.',
    steps: pages.map(({ title, why, term }, i) => ({ id: `step-${i + 1}`, title, why, terms: [term], place: terms[i]!.place, done: false })),
    firstBuild: 'Open convert.py and run it with Python 3. Look for 250 mV = 25 C. Then add a sample for 315 mV and see if it gives 31.5 C. This checks the math, not a real sensor.'
  } }
}

/** A small PDF with a standard font. All text above is ASCII, so lengths and offsets count bytes. */
export function sensorReference(): string {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const kids = pages.map(({ title, meaning, lines }) => {
    const text = [title, meaning, ...lines].map((line, i) => `/F1 ${i ? 13 : 21} Tf (${line.replace(/[\\()]/g, '\\$&')}) Tj T*`).join('\n')
    const stream = `BT 44 322 Td 26 TL\n${text}\nET`
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 380] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`)
    return `${objects.length} 0 R`
  })
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`
  let pdf = '%PDF-1.4\n'
  const entries = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return `${String(offset).padStart(10, '0')} 00000 n \n`
  })
  const size = objects.length + 1
  return `${pdf}xref\n0 ${size}\n0000000000 65535 f \n${entries.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`
}
