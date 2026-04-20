<template>
  <div class="chart-container">
    <div class="controls">
      <label>币种:</label>
      <select v-model="symbol" @change="fetchAndDrawData">
        <option value="BTCUSDT">BTCUSDT</option>
        <option value="ETHUSDT">ETHUSDT</option>
        <option value="SOLUSDT">SOLUSDT</option>
      </select>
      <label>周期:</label>
      <select v-model="interval" @change="fetchAndDrawData">
        <option value="1m">1分钟</option>
        <option value="5m">5分钟</option>
        <option value="15m">15分钟</option>
        <option value="1h">1小时</option>
        <option value="4h">4小时</option>
        <option value="1d">1天</option>
      </select>

      <label>开始:</label>
      <input type="datetime-local" v-model="startDate" />
      <label>结束:</label>
      <input type="datetime-local" v-model="endDate" />

      <button @click="fetchAndDrawData">加载数据</button>
      
      <div class="divider"></div>

      <label class="checkbox-label">
        <input type="checkbox" v-model="showPeaks" @change="handlePeaksToggle"> 
        显示高低点
      </label>
      <label v-if="showPeaks" title="价格回撤多少才确认顶底">
        阈值(%):
        <input type="number" v-model.number="peakThreshold" step="0.1" min="0.1" @change="triggerPeakCalculation" style="width: 50px;">
      </label>
      <span v-if="isCalculating" class="status-text calculating">计算中...</span>

      <div class="divider"></div>

      <button @click="startReplay" :disabled="isReplaying || !klineData.length">
        {{ isReplaying ? '回放中...' : '回放' }}
      </button>
      <button @click="stopReplay" :disabled="!isReplaying">停止</button>
      
      <button @click="toggleDrawRectangleMode" :class="{ active: isDrawingRectangle }">
        {{ isDrawingRectangle ? '取消绘制' : '画矩形' }}
      </button>
      <button @click="clearRectangles" v-if="drawnRectangles.length > 0">清除</button>

    </div>
    
    <div ref="chartContainer" class="kline-chart">
      <div v-for="(rect, index) in drawnRectangles" 
           :key="index"
           class="drawn-rectangle"
           :style="getRectangleStyle(rect)">
      </div>
    </div>

    <div v-if="loading" class="loading-overlay">正在加载数据...</div>
    <div v-if="error" class="error-message">加载失败：{{ error }}</div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch } from 'vue';
import { createChart, ColorType } from 'lightweight-charts';
import axios from 'axios';
import dayjs from 'dayjs';

// 引入 Worker (Vite 语法)
// 确保 src/js/peak.worker.js 文件存在
import PeakWorker from './js/peak.worker.js?worker';

// ----------------- 状态管理 -----------------
const chartContainer = ref(null);
let chart = null;
let candleSeries = null;

const symbol = ref('BTCUSDT');
const interval = ref('1h');
const loading = ref(false);
const error = ref('');

const now = dayjs();
const startDate = ref(now.subtract(30, 'day').format('YYYY-MM-DDTHH:mm'));
const endDate = ref(now.format('YYYY-MM-DDTHH:mm'));

const klineData = ref([]); 
const isReplaying = ref(false);
let replayIndex = 0;
let replayTimer = null;

// --- 矩形绘制相关状态 ---
const isDrawingRectangle = ref(false); 
const currentRectanglePoints = ref([]); 
const drawnRectangles = ref([]); 

// --- 高低点检测相关状态 (新增) ---
const showPeaks = ref(false); // 是否显示
const peakThreshold = ref(1.0); // 阈值百分比 (例如 1.0 代表 1%)
const isCalculating = ref(false);
let peakWorker = null;

// ----------------- 常量配置 -----------------
const BINANCE_FUTURES_API = 'https://fapi.binance.com/fapi/v1/klines';

// ----------------- Worker 初始化与逻辑 (新增) -----------------

const initWorker = () => {
  if (peakWorker) return;
  
  // 实例化 Worker
  peakWorker = new PeakWorker();

  // 接收计算结果
  peakWorker.onmessage = (e) => {
    isCalculating.value = false;
    const { type, peaks, valleys, message } = e.data;

    if (type === 'success') {
      updatePeakMarkers(peaks, valleys);
    } else {
      console.error('Worker Calculation Error:', message);
    }
  };

  peakWorker.onerror = (e) => {
    isCalculating.value = false;
    console.error('Worker Script Error:', e);
  };
};

const triggerPeakCalculation = () => {
  // 如果没有数据或未开启显示，则清除标记
  if (!showPeaks.value || klineData.value.length < 10) {
    if (candleSeries) candleSeries.setMarkers([]);
    return;
  }

  if (!peakWorker) initWorker();
  
  isCalculating.value = true;

  // 提取 High 和 Low 数组
  // Worker 只需要纯数值数组，不需要整个对象
  const highs = klineData.value.map(d => d.high);
  const lows = klineData.value.map(d => d.low);

  // 计算绝对价格阈值 (基于最新价格的百分比，用于无未来函数算法)
  // 或者让 Worker 内部处理相对百分比。
  // 这里我们发送相对百分比 0.01 (1%)
  const thresholdRate = peakThreshold.value / 100;

  // 发送指令给 Worker
  peakWorker.postMessage({
    highs: highs,
    lows: lows,
    threshold: thresholdRate, // 传入百分比，Worker 需支持
    minDist: 5,               // 最小间距 (作为辅助过滤)
    type: 'calculate'         // 可以扩展支持 'history' 或 'realtime'
  });
};

const handlePeaksToggle = () => {
  if (showPeaks.value) {
    triggerPeakCalculation();
  } else {
    if (candleSeries) candleSeries.setMarkers([]);
  }
};

const updatePeakMarkers = (peakIndexes, valleyIndexes) => {
  if (!candleSeries) return;

  const markers = [];

  // 波峰 (Top) - 红色向下箭头
  peakIndexes.forEach(idx => {
    if (klineData.value[idx]) {
      markers.push({
        time: klineData.value[idx].time,
        position: 'aboveBar',
        color: '#e91e63',
        shape: 'arrowDown',
        text: 'Top',
        size: 1
      });
    }
  });

  // 波谷 (Bot) - 蓝色向上箭头
  valleyIndexes.forEach(idx => {
    if (klineData.value[idx]) {
      markers.push({
        time: klineData.value[idx].time,
        position: 'belowBar',
        color: '#2196F3',
        shape: 'arrowUp',
        text: 'Bot',
        size: 1
      });
    }
  });

  // 必须按时间排序
  markers.sort((a, b) => a.time - b.time);

  candleSeries.setMarkers(markers);
};

// ----------------- 数据处理与图表绘制 -----------------

const formatKlineData = (data) => {
  return data.map(item => ({
    time: item[0] / 1000, 
    open: parseFloat(item[1]),
    high: parseFloat(item[2]),
    low: parseFloat(item[3]),
    close: parseFloat(item[4]),
  }));
};

const fetchAndDrawData = async () => {
  error.value = '';
  loading.value = true;
  stopReplay();
  
  // 清除旧的 Markers 和 矩形
  if (candleSeries) candleSeries.setMarkers([]);
  clearRectangles();

  try {
    const startTimestamp = dayjs(startDate.value).valueOf();
    const endTimestamp = dayjs(endDate.value).valueOf();
    
    if (startTimestamp >= endTimestamp) {
      error.value = '开始日期必须早于结束日期。';
      loading.value = false;
      return;
    }

    const response = await axios.get(BINANCE_FUTURES_API, {
      params: {
        symbol: symbol.value,
        interval: interval.value,
        startTime: startTimestamp, 
        endTime: endTimestamp,     
        limit: 1500, 
      },
    });

    const rawData = response.data;
    if (!rawData || rawData.length === 0) {
        klineData.value = [];
        candleSeries.setData([]);
        error.value = '指定范围内无数据。';
        return;
    }

    klineData.value = formatKlineData(rawData);
    
    // 渲染全量数据 (如果不回放) 或者 第一帧 (如果准备回放)
    // 这里为了方便查看高低点，默认先渲染全量
    candleSeries.setData(klineData.value);

    // 数据加载完毕，如果开关开启，触发计算
    if (showPeaks.value) {
      triggerPeakCalculation();
    }

    // 重置回放索引
    replayIndex = klineData.value.length - 1; 

  } catch (err) {
    console.error('获取币安数据失败:', err);
    error.value = 'API请求失败，请检查网络或参数。';
  } finally {
    loading.value = false;
  }
};

// ----------------- 数据回放逻辑 -----------------

const startReplay = () => {
  if (isReplaying.value || klineData.value.length === 0) return;

  // 如果当前显示的是全量数据，先清空，从头开始
  // 或者从当前位置继续? 这里简化为从头开始
  replayIndex = 0;
  candleSeries.setData([klineData.value[0]]);
  
  isReplaying.value = true;
  
  replayTimer = setInterval(() => {
    if (replayIndex < klineData.value.length - 1) {
      replayIndex++;
      const nextCandle = klineData.value[replayIndex];
      candleSeries.update(nextCandle); 
      // 注意：回放时，实时计算高低点开销较大
      // 如果需要回放时动态显示高低点，需要在这里调用 triggerPeakCalculation()
      // 但为了性能，通常建议回放结束后再显示，或者降低计算频率
    } else {
      stopReplay();
      console.log('回放结束');
    }
  }, 100); 
};

const stopReplay = () => {
  if (replayTimer) {
    clearInterval(replayTimer);
    replayTimer = null;
  }
  isReplaying.value = false;
};

// ----------------- 矩形绘制逻辑 -----------------

const toggleDrawRectangleMode = () => {
  isDrawingRectangle.value = !isDrawingRectangle.value;
  currentRectanglePoints.value = [];
};

const clearRectangles = () => {
  drawnRectangles.value = [];
};

const handleChartClick = (param) => {
  if (!isDrawingRectangle.value || !param.time) return;

  if (param.point && param.seriesPrices.get(candleSeries)) {
    const price = param.seriesPrices.get(candleSeries).close;
    const time = param.time;

    currentRectanglePoints.value.push({ time, price });

    if (currentRectanglePoints.value.length === 2) {
      const [point1, point2] = currentRectanglePoints.value;
      drawnRectangles.value.push({
        time1: point1.time,
        price1: point1.price,
        time2: point2.time,
        price2: point2.price,
      });
      currentRectanglePoints.value = []; 
    }
  }
};

const getRectangleStyle = (rect) => {
  if (!chart || !candleSeries) return {};

  const timeScale = chart.timeScale();
  const priceScale = candleSeries.priceScale();

  // 获取坐标
  const x1 = timeScale.timeToCoordinate(rect.time1);
  const y1 = priceScale.priceToCoordinate(rect.price1);
  const x2 = timeScale.timeToCoordinate(rect.time2);
  const y2 = priceScale.priceToCoordinate(rect.price2);

  // 坐标可能为 null (如果点在可视区域外太远)
  if (x1 === null || x2 === null || y1 === null || y2 === null) return { display: 'none' };

  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.abs(x1 - x2);
  const height = Math.abs(y1 - y2);

  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  };
};

// ----------------- 生命周期 -----------------

onMounted(() => {
  // 初始化 Worker
  initWorker();

  chart = createChart(chartContainer.value, {
    width: chartContainer.value.clientWidth,
    height: 500, // 增加高度
    layout: {
      textColor: '#d1d4dc',
      background: { type: ColorType.Solid, color: '#131722' },
    },
    grid: {
      vertLines: { color: 'rgba(42, 46, 57, 0.5)' },
      horzLines: { color: 'rgba(42, 46, 57, 0.5)' },
    },
    timeScale: {
      timeVisible: true,
      secondsVisible: true,
      tickMarkFormatter: (time) => dayjs.unix(time).format('MM-DD HH:mm'),
    },
    rightPriceScale: {
      borderColor: 'rgba(197, 203, 206, 0.8)',
    },
    crosshair: {
      mode: 1, // Normal Mode
    },
  });

  candleSeries = chart.addCandlestickSeries({
    upColor: '#0ECB81',
    downColor: '#F6465D',
    borderVisible: false,
    wickUpColor: '#0ECB81',
    wickDownColor: '#F6465D',
  });

  const resizeObserver = new ResizeObserver(() => {
    if (chartContainer.value) {
        chart.applyOptions({ width: chartContainer.value.clientWidth });
        drawnRectangles.value = [...drawnRectangles.value]; // 触发重绘
    }
  });
  resizeObserver.observe(chartContainer.value);
  
  chart.subscribeClick(handleChartClick);

  fetchAndDrawData();
});

onUnmounted(() => {
  if (peakWorker) peakWorker.terminate();
  if (chart) {
    chart.unsubscribeClick(handleChartClick);
    chart.remove();
  }
  stopReplay();
});

</script>

<style scoped>
.chart-container {
  padding: 15px;
  background-color: #131722;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100vh; /* 占满屏幕 */
}

.kline-chart {
  flex: 1;
  width: 100%;
  margin-top: 10px;
  position: relative;
  overflow: hidden;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  color: #d1d4dc;
  padding: 10px;
  background: #1e222d;
  border-radius: 6px;
}

.divider {
  width: 1px;
  height: 24px;
  background-color: #363a45;
  margin: 0 5px;
}

.controls label {
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 5px;
}

.controls select,
.controls button,
.controls input {
  padding: 6px 10px;
  border-radius: 4px;
  border: 1px solid #363a45;
  background-color: #2a2e39;
  color: #d1d4dc;
  cursor: pointer;
  font-size: 13px;
  outline: none;
}

.controls button:hover:not(:disabled) {
  background-color: #2962ff;
  border-color: #2962ff;
  color: white;
}

.controls button.active {
  background-color: #2962ff;
  color: white;
}

.controls button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.checkbox-label {
  cursor: pointer;
  user-select: none;
}
.checkbox-label input {
  cursor: pointer;
}

.status-text {
  font-size: 12px;
  color: #848e9c;
}
.status-text.calculating {
  color: #F0B90B;
  animation: pulse 1.5s infinite;
}

@keyframes pulse {
  0% { opacity: 0.5; }
  50% { opacity: 1; }
  100% { opacity: 0.5; }
}

.loading-overlay, .error-message {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 15px 30px;
  background-color: rgba(30, 34, 45, 0.9);
  color: white;
  border-radius: 8px;
  z-index: 20;
  box-shadow: 0 4px 12px rgba(0,0,0,0.5);
}

.error-message {
  color: #ff5252;
  border: 1px solid #ff5252;
}

.drawn-rectangle {
  position: absolute;
  background-color: rgba(41, 98, 255, 0.2);
  border: 2px solid #2962ff;
  pointer-events: none;
  z-index: 10;
}
</style>