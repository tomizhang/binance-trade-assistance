// js/peak.worker.js
import PeakDetector from './peak2.js';

// --- 辅助函数：计算数组的均值和标准差 ---
function calculateMeanAndStdDev(data) {
    const n = data.length;
    if (n === 0) return { mean: 0, stdDev: 0 };

    let sum = 0;
    for (let i = 0; i < n; i++) {
        sum += data[i];
    }
    const mean = sum / n;

    let sumSqDiff = 0;
    for (let i = 0; i < n; i++) {
        const diff = data[i] - mean;
        sumSqDiff += diff * diff;
    }
    // 总体标准差
    const stdDev = Math.sqrt(sumSqDiff / n);

    return { mean, stdDev };
}

// --- 辅助函数：计算SMA (简单移动平均) ---
function calculateSMA(data, period) {
    const sma = [];
    for (let i = 0; i < data.length; i++) {
        if (i < period - 1) {
            sma.push(0);
            continue;
        }
        let sum = 0;
        for (let j = 0; j < period; j++) {
            sum += data[i - j];
        }
        sma.push(sum / period);
    }
    return sma;
}

// --- 核心逻辑 1：计算高低点 (Fractals / Local Extrema) ---
// 简单的左右 N 根K线极值法
function calculatePeaks(times, highs, lows, leftLen = 5, rightLen = 5) {
    const peaks = [];
    const valleys = [];

    for (let i = leftLen; i < times.length - rightLen; i++) {
        let isPeak = true;
        let isValley = true;

        // 检查高点
        for (let j = i - leftLen; j <= i + rightLen; j++) {
            if (j === i) continue;
            if (highs[j] >= highs[i]) {
                isPeak = false;
                break;
            }
        }

        // 检查低点
        for (let j = i - leftLen; j <= i + rightLen; j++) {
            if (j === i) continue;
            if (lows[j] <= lows[i]) {
                isValley = false;
                break;
            }
        }

        if (isPeak) peaks.push(i);
        if (isValley) valleys.push(i);
    }

    return { peaks, valleys };
}

// --- 核心逻辑 2：计算简单趋势线 (示例逻辑) ---
// 连接最近的两个高点或低点
function calculateTrendLines(peaks, valleys, times, highs, lows) {
    const lines = [];
    // 仅作示例：连接最后两个高点
    if (peaks.length >= 2) {
        const p1 = peaks[peaks.length - 2];
        const p2 = peaks[peaks.length - 1];
        lines.push({
            type: 'resistance',
            data: [
                { time: times[p1], value: highs[p1] },
                { time: times[p2], value: highs[p2] }
            ]
        });
    }
    // 连接最后两个低点
    if (valleys.length >= 2) {
        const v1 = valleys[valleys.length - 2];
        const v2 = valleys[valleys.length - 1];
        lines.push({
            type: 'support',
            data: [
                { time: times[v1], value: lows[v1] },
                { time: times[v2], value: lows[v2] }
            ]
        });
    }
    return lines;
}

// --- 核心逻辑 3：计算成交量反转 (支持动态 Z-Score) ---
function calculateVolReversal(times, opens, closes, volumes, config) {
    const { period, mode, threshold } = config; 
    // mode: 'fixed' | 'dynamic'
    
    const markers = [];

    // 从第 period 根开始，确保有足够历史数据
    for (let i = period; i < times.length; i++) {
        const currentVol = volumes[i];
        const open = opens[i];
        const close = closes[i];
        const time = times[i];

        // 获取前 N 根成交量 (不含当前)
        const historyVols = volumes.slice(i - period, i);

        let isSpike = false;
        let debugText = "";

        if (mode === 'dynamic') {
            // --- 动态 Z-Score 模式 ---
            const { mean, stdDev } = calculateMeanAndStdDev(historyVols);
            
            // 避免除零
            if (stdDev < 0.000001) {
                isSpike = currentVol > mean * 2; 
            } else {
                const zScore = (currentVol - mean) / stdDev;
                isSpike = zScore >= threshold; 
                // debugText = `(Z:${zScore.toFixed(1)})`; // 可选：显示Z值
            }
        } else {
            // --- 固定倍数模式 ---
            const { mean } = calculateMeanAndStdDev(historyVols);
            if (mean > 0) {
                isSpike = currentVol >= (mean * threshold);
            }
        }

        if (isSpike) {
            // 阳线 + 爆量 = V-Short (潜在做空)
            if (close > open) {
                markers.push({
                    time: time,
                    position: 'aboveBar',
                    color: '#e91e63',
                    shape: 'arrowDown',
                    text: 'V-Short' + debugText,
                    size: 1
                });
            }
            // 阴线 + 爆量 = V-Long (潜在做多)
            else if (close < open) {
                markers.push({
                    time: time,
                    position: 'belowBar',
                    color: '#2196F3',
                    shape: 'arrowUp',
                    text: 'V-Long' + debugText,
                    size: 1
                });
            }
        }
    }
    return markers;
}

// --- 消息监听 ---
self.onmessage = (e) => {
    const { type } = e.data;

    if (type === 'calculate') {
        // 计算高低点
        const { times, highs, lows } = e.data;
        // 这里简单使用 5 作为左右周期，实际可从 e.data 传入参数
        const { peaks, valleys } = calculatePeaks(times, highs, lows, 5, 5);
        const lines = calculateTrendLines(peaks, valleys, times, highs, lows);
        
        self.postMessage({ type: 'success', peaks, valleys, lines });
    } 
    else if (type === 'calculateVol') {
        // 计算成交量反转
        const { times, opens, closes, volumes, period, mode, threshold } = e.data;
        try {
            const markers = calculateVolReversal(times, opens, closes, volumes, { period, mode, threshold });
            self.postMessage({ type: 'volSuccess', markers });
        } catch (err) {
            self.postMessage({ type: 'error', message: err.message });
        }
    }
};