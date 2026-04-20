// js/peak.js
export default class PeakDetector {
    // ... (此处填入之前生成的 JavaScript 版本的 PeakDetector 代码) ...
    /**
     * 峰值检测主程序
     * @param {number[]} y - 输入信号数据
     * @param {number} thres - 阈值 (0.0 - 1.0)
     * @param {number} minDist - 两个峰值之间的最小距离
     * @param {boolean} thresAbs - 如果为 true，thres 被视为绝对值；否则为相对值
     * @returns {number[]} 峰值的索引数组
     */
    static indexes(y, thres = 0.3, minDist = 1, thresAbs = false) {
        if (!y || y.length < 2) {
            return [];
        }

        // --- 1. 处理阈值 ---
        let actualThres = thres;
        if (!thresAbs) {
            // 手动计算 min/max，避免扩展运算符在极大数组时导致堆栈溢出
            let min = Infinity;
            let max = -Infinity;
            for (let val of y) {
                if (val < min) min = val;
                if (val > max) max = val;
            }
            actualThres = thres * (max - min) + min;
        }

        // --- 2. 计算一阶差分 (dy) ---
        const dy = new Array(y.length - 1);
        for (let i = 0; i < y.length - 1; i++) {
            dy[i] = y[i + 1] - y[i];
        }

        // --- 3. 处理平台 (Plateau) ---
        // JavaScript 中浮点数比较通常需要一个极小值 (epsilon)，
        // 但为了匹配 C# decimal 的逻辑，这里使用非常严格的检查，或者使用极小的 epsilon
        const EPSILON = 1e-14; 
        const zeros = [];
        
        for (let i = 0; i < dy.length; i++) {
            if (Math.abs(dy[i]) < EPSILON) {
                zeros.push(i);
            }
        }

        if (zeros.length > 0) {
            // 找到连续的零序列
            const plateaus = [];
            let currentPlateau = [zeros[0]];

            for (let i = 1; i < zeros.length; i++) {
                if (zeros[i] === zeros[i - 1] + 1) {
                    currentPlateau.push(zeros[i]);
                } else {
                    plateaus.push(currentPlateau);
                    currentPlateau = [zeros[i]];
                }
            }
            plateaus.push(currentPlateau);

            // 填充逻辑
            for (const plateau of plateaus) {
                const first = plateau[0];
                const last = plateau[plateau.length - 1];

                // 左侧斜率
                let leftValue = 0;
                if (first > 0) {
                    leftValue = dy[first - 1];
                } else if (last < dy.length - 1) {
                    leftValue = dy[last + 1];
                }

                // 右侧斜率
                let rightValue = 0;
                if (last < dy.length - 1) {
                    rightValue = dy[last + 1];
                } else if (first > 0) {
                    rightValue = dy[first - 1];
                }

                const medianIndex = first + Math.floor((last - first) / 2);

                for (const idx of plateau) {
                    if (idx <= medianIndex) {
                        dy[idx] = leftValue;
                    } else {
                        dy[idx] = rightValue;
                    }
                }
            }
        }

        // --- 4. 寻找峰值 ---
        // 峰值定义：斜率从正变为负
        let peakCandidates = [];
        for (let i = 0; i < dy.length - 1; i++) {
            if (dy[i] > EPSILON && dy[i + 1] < -EPSILON) {
                const peakIndex = i + 1;
                if (y[peakIndex] > actualThres) {
                    peakCandidates.push(peakIndex);
                }
            }
        }

        // --- 5. 处理最小距离 (包含未来函数逻辑) ---
        if (peakCandidates.length > 1 && minDist > 1) {
            // 按幅度降序排列
            // 注意：此处使用了 slice() 浅拷贝防止改变原数组顺序，但这在下面逻辑中会被重构
            const sortedPeaks = [...peakCandidates].sort((a, b) => y[b] - y[a]);
            
            const removed = new Array(y.length).fill(false);
            
            for (const p of sortedPeaks) {
                if (removed[p]) continue;

                const start = Math.max(0, p - minDist);
                const end = Math.min(y.length - 1, p + minDist);

                for (let j = start; j <= end; j++) {
                    removed[j] = true;
                }
                // 恢复自己
                removed[p] = false;
            }

            // 过滤并重新排序（按索引从小到大）
            return peakCandidates
                .filter(p => !removed[p])
                .sort((a, b) => a - b);
        }

        return peakCandidates;
    }

    /**
     * 计算质心 (辅助方法)
     */
    static centroid(x, y) {
        if (x.length !== y.length) {
            throw new Error("Arrays x and y must have the same length");
        }

        let sumXY = 0;
        let sumY = 0;

        for (let i = 0; i < x.length; i++) {
            sumXY += x[i] * y[i];
            sumY += y[i];
        }

        if (Math.abs(sumY) < 1e-14) return 0;

        return sumXY / sumY;
    }
    // 为了节省篇幅，这里简写核心调用逻辑，请确保包含 indexes 方法
    static indexes(y, thres = 0.3, minDist = 1, thresAbs = false) {
        if (!y || y.length < 2) return [];

        // --- 1. 处理阈值 ---
        let actualThres = thres;
        if (!thresAbs) {
            let min = Infinity, max = -Infinity;
            for (let val of y) {
                if (val < min) min = val;
                if (val > max) max = val;
            }
            actualThres = thres * (max - min) + min;
        }

        // --- 2. 计算差分 ---
        const dy = new Array(y.length - 1);
        for (let i = 0; i < y.length - 1; i++) {
            dy[i] = y[i + 1] - y[i];
        }

        // ... (包含之前的 Plateau 处理、寻峰、minDist 过滤逻辑) ...
        
        // 简化的寻峰逻辑示例 (请使用完整版以获得最佳效果):
        let peakCandidates = [];
        const EPSILON = 1e-14;
        for (let i = 0; i < dy.length - 1; i++) {
            if (dy[i] > EPSILON && dy[i + 1] < -EPSILON) {
                if (y[i + 1] > actualThres) peakCandidates.push(i + 1);
            }
        }
        
        // 处理 minDist
        if (peakCandidates.length > 1 && minDist > 1) {
             const sortedPeaks = [...peakCandidates].sort((a, b) => y[b] - y[a]);
             const removed = new Array(y.length).fill(false);
             for (const p of sortedPeaks) {
                 if (removed[p]) continue;
                 const start = Math.max(0, p - minDist);
                 const end = Math.min(y.length - 1, p + minDist);
                 for (let j = start; j <= end; j++) removed[j] = true;
                 removed[p] = false;
             }
             return peakCandidates.filter(p => !removed[p]).sort((a, b) => a - b);
        }

        return peakCandidates;
    }
}