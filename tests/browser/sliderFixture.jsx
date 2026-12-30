import React, { useState } from 'react';
import { Slider } from '../../src/ui/molecules/Slider/Slider.jsx';

export function SliderFixture() {
  return <main>
    {['card', 'row', 'flat', 'inline'].map((variant) => <SliderProbe key={variant} variant={variant} />)}
    <SliderProbe variant="row" legacy />
    <button>Leave input</button>
  </main>;
}

function SliderProbe({ variant, legacy = false }) {
  const [value, setValue] = useState(0);
  const label = legacy ? 'Legacy slider' : `${variant} budget`;
  return <section aria-label={label}>
    <Slider label={label} variant={variant} value={value} min={0} max={100}
      inputMax={200} step={1} unit="%" zeroLabel={legacy ? undefined : 'Auto'}
      defaultValue={0} onChange={setValue} />
    <output aria-label={`${label} value`}>{value}</output>
  </section>;
}