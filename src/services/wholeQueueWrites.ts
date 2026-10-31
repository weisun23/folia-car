let writes = 0;

/** 记录整队列替换，供等待中的普通播放路径判断是否已经失效。 */
export const noteWholeQueueWrite = () => { writes += 1; };

/** 计数只增长，等待前后比较以保留较新的队列。 */
export const wholeQueueWritesSoFar = () => writes;
