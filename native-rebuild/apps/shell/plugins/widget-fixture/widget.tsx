import { useState, widget } from '@kong/widget';

export default widget({ size: [400, 190] }, () => {
  const [on, setOn] = useState(false);
  return (
    <panel onDoublePress={() => setOn((old) => !old)}>
      <text>{on ? 'ON' : 'OFF'}</text>
    </panel>
  );
});
