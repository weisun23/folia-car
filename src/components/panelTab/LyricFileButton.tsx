import React, { useRef } from 'react';
import { FileInput } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PanelButton } from './shell/PanelButton';

// 歌词文件按钮保留本地导入，直接复用原来的解析回调。
const LYRIC_IMPORT_ACCEPT = '.lrc,.vtt,.ttml,.qrc,.yrc,.krc,.txt,.fia,.json';

type LyricFileButtonProps = {
    isDaylight: boolean;
    onImportLyrics?: (content: string, fileName: string) => void;
};

/** 只在当前播放源支持导入时提供文件选择，不再挂载导出专用弹窗。 */
const LyricFileButton: React.FC<LyricFileButtonProps> = ({ onImportLyrics }) => {
    const { t } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);
    if (!onImportLyrics) return null;

    const handleImportChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const content = reader.result as string | null;
            if (content) onImportLyrics(content, file.name);
        };
        reader.onerror = () => console.warn('[LyricFileButton] 读取歌词文件失败', reader.error);
        reader.readAsText(file);
    };

    return <>
        <PanelButton grow icon={FileInput} onClick={() => inputRef.current?.click()}>{t('lyricFile.importChoose')}</PanelButton>
        <input type="file" accept={LYRIC_IMPORT_ACCEPT} ref={inputRef} className="hidden" onChange={handleImportChange} />
    </>;
};

export default LyricFileButton;
