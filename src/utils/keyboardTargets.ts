// 通用文本输入目标、模态窗口和对话框检测。
export const isTextEntryTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) {
        return false;
    }

    const tagName = target.tagName.toLowerCase();
    return tagName === 'input'
        || tagName === 'textarea'
        || tagName === 'select'
        || target.isContentEditable
        || target.matches('[role="combobox"][aria-expanded="true"]')
        || target.closest('[role="menu"]') !== null;
};

/**
 * 当前有没有模态窗口声明自己接管了键盘。
 *
 * 用 DOM 属性而不是共享 state，是这个仓库既有的约定：每个模态自己挂
 * data-folia-keyboard-window="true"，全局热键查一次属性即可让路，不需要谁去订阅谁。
 */
export const hasBlockingWindow = () => Boolean(
    document.querySelector('[data-folia-keyboard-window="true"]')
);

/** 当前是否打开了需要独占焦点的通用对话框。 */
export const hasOpenSheet = () => Boolean(document.querySelector('[data-folia-sheet="true"]'));
