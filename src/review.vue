<template>
  <div class="chart-container">
    <div class="controls">
      <label>币种:</label>
      <select v-model="symbol" @change="fetchAndDrawData">
        <option value="BTCUSDT">BTCUSDT (比特币)</option>
        <option value="ETHUSDT">ETHUSDT (以太坊)</option>
      </select>
      <label>周期:</label>
      <select v-model="interval" @change="fetchAndDrawData">
        <option value="1m">1分钟</option>
        <option value="5m">5分钟</option>
        <option value="1h">1小时</option>
        <option value="1d">1天</option>
      </select>

      <label>开始日期:</label>
      <input type="datetime-local" v-model="startDate" />
      <label>结束日期:</label>
      <input type="datetime-local" v-model="endDate" />

      <button @click="fetchAndDrawData">加载数据</button>
      <button @click="startReplay" :disabled="isReplaying || !klineData.length">
        {{ isReplaying ? '回放中...' : '开始回放' }}
      </button>
      <button @click="stopReplay" :disabled="!isReplaying">停止回放</button>
      
      <button @click="toggleDrawRectangleMode">
        {{ isDrawingRectangle ? '取消绘制矩形' : '绘制矩形' }}
      </button>
      <button @click="clearRectangles" v-if="drawnRectangles.length > 0">清除所有矩形</button>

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
import { ref, onMounted, onUnmounted } from 'vue';
import { createChart, ColorType } from 'lightweight-charts';
import axios from 'axios';
import dayjs from 'dayjs';

// ----------------- 状态管理 -----------------
const chartContainer = ref(null);
let chart = null;
let candleSeries = null;

const symbol = ref('BTCUSDT');
const interval = ref('1h');
const loading = ref(false);
const error = ref('');

const now = dayjs();
const startDate = ref(now.subtract(7, 'day').format('YYYY-MM-DDTHH:mm'));
const endDate = ref(now.format('YYYY-MM-DDTHH:mm'));

const klineData = ref([]); 
const isReplaying = ref(false);
let replayIndex = 0;
let replayTimer = null;

// --- 矩形绘制相关状态 ---
const isDrawingRectangle = ref(false); // 是否处于绘制矩形模式
const currentRectanglePoints = ref([]); // 存储当前绘制中的两个点 {time, price}
const drawnRectangles = ref([]); // 存储已绘制的矩形 {time1, price1, time2, price2}

// ----------------- 常量配置 -----------------
const BINANCE_FUTURES_API = 'https://fapi.binance.com/fapi/v1/klines';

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
    
    const initialData = klineData.value.slice(0, 1);
    candleSeries.setData(initialData);

    replayIndex = 1;

  } catch (err) {
    console.error('获取币安数据失败:', err);
    error.value = 'API请求失败，请检查网络或参数。';
  } finally {
    loading.value = false;
  }
};

// ----------------- 数据回放逻辑 -----------------

const startReplay = () => {
  if (isReplaying.value || replayIndex >= klineData.value.length) {
    return;
  }

  isReplaying.value = true;
  
  replayTimer = setInterval(() => {
    if (replayIndex < klineData.value.length) {
      const nextCandle = klineData.value[replayIndex];
      candleSeries.update(nextCandle); 
      replayIndex++;
      chart.timeScale().scrollToRealTime();
    } else {
      stopReplay();
      console.log('回放结束');
    }
  }, 200); 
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
  currentRectanglePoints.value = []; // 每次切换模式都清空当前点
  if (isDrawingRectangle.value) {
    console.log('进入绘制矩形模式，请点击图表选择两个点。');
  } else {
    console.log('退出绘制矩形模式。');
  }
};

const clearRectangles = () => {
  drawnRectangles.value = [];
};

/**
 * 处理图表点击事件，用于绘制矩形
 */
const handleChartClick = (param) => {
  if (!isDrawingRectangle.value || !param.time) {
    return; // 不在绘制模式或点击无效
  }

  // 确保有价格数据，否则无法获取价格坐标
  if (param.point && param.seriesPrices.get(candleSeries)) {
    const price = param.seriesPrices.get(candleSeries).close; // 或其他合适的参考价格
    const time = param.time; // Lightweight Charts 提供的秒级时间戳

    currentRectanglePoints.value.push({ time, price });

    if (currentRectanglePoints.value.length === 2) {
      // 收集到两个点后，绘制矩形
      const [point1, point2] = currentRectanglePoints.value;
      drawnRectangles.value.push({
        time1: point1.time,
        price1: point1.price,
        time2: point2.time,
        price2: point2.price,
      });
      currentRectanglePoints.value = []; // 清空，为下一次绘制做准备
      // isDrawingRectangle.value = false; // 绘制完一个矩形后自动退出绘制模式
      console.log('矩形已绘制:', drawnRectangles.value[drawnRectangles.value.length - 1]);
    }
  }
};

/**
 * 根据矩形数据计算 CSS 样式
 */
const getRectangleStyle = (rect) => {
  if (!chart || !candleSeries) return {};

  // 获取时间轴和价格轴
  const timeScale = chart.timeScale();
  const priceScale = candleSeries.priceScale();

  // 将图表时间/价格坐标转换为屏幕像素坐标
  // 注意：chart.timeScale().timeToCoordinate() 返回的是 x 坐标
  //      series.priceToCoordinate() 返回的是 y 坐标
  const x1 = timeScale.timeToCoordinate(rect.time1);
  const y1 = priceScale.priceToCoordinate(rect.price1);
  const x2 = timeScale.timeToCoordinate(rect.time2);
  const y2 = priceScale.priceToCoordinate(rect.price2);

  // 计算矩形的 left, top, width, height
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.abs(x1 - x2);
  const height = Math.abs(y1 - y2);

  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    // 可以添加更多样式，如边框、背景色等
  };
};


// ----------------- 生命周期钩子与图表初始化 -----------------

onMounted(() => {
  chart = createChart(chartContainer.value, {
    width: chartContainer.value.clientWidth,
    height: 400,
    layout: {
      textColor: '#d1d4dc',
      background: { type: ColorType.Solid, color: '#131722' },
    },
    grid: {
      vertLines: { color: 'rgba(42, 46, 57, 0)' },
      horzLines: { color: 'rgba(42, 46, 57, 0.6)' },
    },
    timeScale: {
      timeVisible: true,
      secondsVisible: true,
      tickMarkFormatter: (time) => {
        return dayjs.unix(time).format('YYYY-MM-DD HH:mm:ss');
      }
    },
    watermark: {
      visible: true,
      fontSize: 24,
      horzAlign: 'left',
      vertAlign: 'top',
      color: 'rgba(255, 255, 255, 0.5)',
      text: 'Lightweight Charts K线图',
    },
  });

  candleSeries = chart.addCandlestickSeries({
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderVisible: false,
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
  });

  const resizeObserver = new ResizeObserver(() => {
    chart.applyOptions({ width: chartContainer.value.clientWidth });
    // 窗口大小改变时，重新计算并渲染矩形位置
    if (drawnRectangles.value.length > 0) {
      // 触发样式重新计算
      drawnRectangles.value = [...drawnRectangles.value]; 
    }
  });
  resizeObserver.observe(chartContainer.value);
  
  // 注册图表点击事件监听器
  chart.subscribeClick(handleChartClick);

  fetchAndDrawData();
});

onUnmounted(() => {
  if (chart) {
    chart.unsubscribeClick(handleChartClick); // 取消订阅
    chart.remove();
  }
  stopReplay();
});

</script>

<style scoped>
.chart-container {
  padding: 20px;
  background-color: #131722;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  position: relative; /* 确保子元素可以相对于它定位 */
}

.kline-chart {
  width: 100%;
  height: 400px; 
  margin-top: 15px;
  position: relative; /* 确保叠加的矩形可以相对于它定位 */
  overflow: hidden; /* 防止矩形超出图表范围 */
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  color: #d1d4dc;
  padding-bottom: 10px;
  border-bottom: 1px solid #2a2e39;
}

.controls label {
    white-space: nowrap;
}

.controls select,
.controls button,
.controls input[type="datetime-local"] {
  padding: 8px 10px;
  border-radius: 4px;
  border: 1px solid #363a45;
  background-color: #2a2e39;
  color: #d1d4dc;
  cursor: pointer;
  font-size: 14px;
  transition: background-color 0.2s, border-color 0.2s;
  min-width: 80px; /* 确保按钮和选择框有最小宽度 */
}

.controls button:hover:not(:disabled) {
  background-color: #363a45;
}

.controls button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.loading-overlay, .error-message {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    padding: 15px 30px;
    background-color: rgba(0, 0, 0, 0.7);
    color: white;
    border-radius: 8px;
    z-index: 10;
}

.error-message {
    background-color: #ef5350;
}

/* 绘制的矩形样式 */
.drawn-rectangle {
  position: absolute;
  background-color: rgba(68, 184, 255, 0.3); /* 半透明蓝色填充 */
  border: 1px solid #44b8ff; /* 蓝色边框 */
  pointer-events: none; /* 确保不阻挡图表事件 */
  z-index: 5; /* 确保在图表之上，但在加载/错误提示之下 */
}
</style>