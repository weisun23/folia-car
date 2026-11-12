import React, { useState } from 'react';
import { PictureChecks } from '../../src/components/modal/settings/kit';
import type { ProbeDefinition } from './definition';

// 复现设置页完整展开的样式选择区，以及弹层内限制高度的独立滚动区。
const options = Array.from({ length: 20 }, (_, index) => ({ value: String(index), label: `样式 ${index + 1}` }));
const PictureChecksScrollProbe: React.FC = () => {
    const [bounded, setBounded] = useState(false);
    const [selected, setSelected] = useState(options.map(option => option.value));
    return <div style={{ padding: 24, color: '#fff', background: '#18181b' }} data-probe-selected={selected.length}>
        <button type="button" data-probe-bounded onClick={() => setBounded(value => !value)}>切换限制高度</button>
        <div data-probe-settings-scroll style={{ height: 420, overflowY: 'auto', overscrollBehavior: 'contain', marginTop: 16 }}>
            <div style={{ height: 80 }}>设置页面</div>
            <PictureChecks value={selected} options={options} picture={value => <span>{value}</span>} columns={4}
                compact label="测试样式" maxHeight={bounded ? 180 : undefined} onChange={setSelected} least={1} />
            <div style={{ height: 1000 }}>后续设置</div>
        </div>
    </div>;
};

export default { id: 'pictureChecksScroll', title: '样式选择区滚动传递', description: '真实滚轮、触摸手势与限高弹层滚动边界', Component: PictureChecksScrollProbe } satisfies ProbeDefinition;
