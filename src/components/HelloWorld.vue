<template>
  <div class="chart-wrapper">
    <div class="toolbar">
      <div class="symbol-info">
        <span class="symbol-name">BTC/USDT</span>
        <span class="status" :class="getStatusClass(apiState)">API: {{ apiState }}</span>
        <span class="status" :class="getStatusClass(streamState)">Stream: {{ streamState }}</span>
        <span class="price" :class="priceColorClass">{{ currentPrice }}</span>
      </div>
      <div class="periods">
        <button
          v-for="p in periods"
          :key="p.key"
          :class="{ active: currentPeriodKey === p.key }"
          @click="changePeriod(p)"
        >
          {{ p.label }}
        </button>
      </div>
    </div>
    <div ref="chartContainer" class="chart-container"></div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { createChart, ColorType } from 'lightweight-charts';

// --- 基础状态 ---
const chartContainer = ref(null);
let chart = null;
let series = null;

// 状态机：disconnected, connecting, connected
const apiState = ref('disconnected'); 
const streamState = ref('disconnected');

const currentPeriodKey = ref('1m');
const currentPrice = ref('--');
const isPriceUp = ref(true);

let lastCandle = null; // 缓存最后一根K线用于合并

// --- WebSocket 实例 ---
let apiSocket = null;    // 用于请求历史数据 (ws-api)
let streamSocket = null; // 用于订阅实时数据 (stream)
let activeRequestId = 0; // 用于匹配请求响应
const requestResolvers = new Map(); // Promise 映射表

// 周期配置
const periods = [
  { label: '1分', key: '1m', binanceParam: '1m' },
  { label: '2分', key: '2m', binanceParam: '1m', isCustom: true, mergeCount: 2 },
  { label: '5分', key: '5m', binanceParam: '5m' },
  { label: '15分', key: '15m', binanceParam: '15m' },
  { label: '1小时', key: '1h', binanceParam: '1h' },
  { label: '4小时', key: '4h', binanceParam: '4h' },
  { label: '日线', key: '1d', binanceParam: '1d' },
];

// --- UI 辅助 ---
const getStatusClass = (status) => {
  if (status === 'connected') return 'status-live';
  if (status === 'connecting') return 'status-loading';
  return 'status-offline';
};
const priceColorClass = computed(() => isPriceUp.value ? 'text-up' : 'text-down');

// --- 1. 初始化 API WebSocket (替代 HTTP) ---
// 这个 Socket 专门用于发送类似 "给我500根K线" 这种指令
const initApiSocket = () => {
  return new Promise((resolve, reject) => {
    apiSocket = new WebSocket('wss://ws-api.binance.com:443/ws-api/v3');
    apiState.value = 'connecting';

    apiSocket.onopen = () => {
      apiState.value = 'connected';
      console.log('API Socket Connected');
      resolve();
    };

    apiSocket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      // 检查是否是我们发出的请求的响应
      if (msg.id && requestResolvers.has(msg.id)) {
        const { resolve: reqResolve, reject: reqReject } = requestResolvers.get(msg.id);
        if (msg.error) {
          reqReject(msg.error);
        } else {
          reqResolve(msg.result);
        }
        requestResolvers.delete(msg.id);
      }
    };

    apiSocket.onerror = (err) => {
      console.error('API Socket Error', err);
      apiState.value = 'disconnected';
      reject(err);
    };
    
    apiSocket.onclose = () => {
      apiState.value = 'disconnected';
    };
  });
};

// 封装一个通用的请求函数
const sendApiRequest = async (method, params) => {
  if (!apiSocket || apiSocket.readyState !== WebSocket.OPEN) {
    await initApiSocket();
  }

  return new Promise((resolve, reject) => {
    const id = `req-${++activeRequestId}`;
    // 存储 Promise 句柄，等待 onmessage 触发
    requestResolvers.set(id, { resolve, reject });

    const payload = {
      id,
      method,
      params
    };
    apiSocket.send(JSON.stringify(payload));
  });
};

// --- 2. 获取历史数据 (通过 WS) ---
const fetchHistoryData = async (periodConfig) => {
  try {
    const limit = periodConfig.isCustom ? 1000 : 500;
    
    // 发送 WebSocket 请求替代 HTTP fetch
    // 币安 WS API 文档: method: "klines"
    const result = await sendApiRequest('klines', {
      symbol: 'BTCUSDT',
      interval: periodConfig.binanceParam,
      limit: limit
    });

    // 处理数据格式
    let formattedData = result.map(item => ({
      time: item[0] / 1000,
      open: parseFloat(item[1]),
      high: parseFloat(item[2]),
      low: parseFloat(item[3]),
      close: parseFloat(item[4]),
    }));

    // 自定义周期合并 (2m)
    if (periodConfig.isCustom) {
      formattedData = mergeCandles(formattedData, periodConfig.mergeCount);
    }

    return formattedData;
  } catch (error) {
    console.error("History fetch failed:", error);
    return [];
  }
};

// --- 3. 实时流 WebSocket (Stream) ---
// 这个 Socket 专门用于接收币安的主动推送
const startStreamSocket = (periodConfig) => {
  if (streamSocket) {
    streamSocket.close();
  }

  const wsInterval = periodConfig.binanceParam;
  const streamName = `btcusdt@kline_${wsInterval}`;
  
  streamSocket = new WebSocket(`wss://stream.binance.com:9443/ws/${streamName}`);
  streamState.value = 'connecting';

  streamSocket.onopen = () => {
    streamState.value = 'connected';
  };

  streamSocket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.e !== 'kline') return;

    const k = msg.k;
    const closePrice = parseFloat(k.c);
    isPriceUp.value = !lastCandle || closePrice >= lastCandle.open;
    currentPrice.value = closePrice.toFixed(2);

    const candleData = {
      time: k.t / 1000,
      open: parseFloat(k.o),
      high: parseFloat(k.h),
      low: parseFloat(k.l),
      close: parseFloat(k.c),
    };

    updateChartFromStream(candleData, periodConfig);
  };

  streamSocket.onclose = () => {
    streamState.value = 'disconnected';
  };
};

// --- 逻辑复用：合并算法 ---
const mergeCandles = (sourceData, mergeCount) => {
  const result = [];
  sourceData.sort((a, b) => a.time - b.time);
  for (let i = 0; i < sourceData.length; i += mergeCount) {
    const chunk = sourceData.slice(i, i + mergeCount);
    if (chunk.length === 0) continue;
    result.push({
      time: chunk[0].time,
      open: chunk[0].open,
      close: chunk[chunk.length - 1].close,
      high: Math.max(...chunk.map(c => c.high)),
      low: Math.min(...chunk.map(c => c.low)),
    });
  }
  return result;
};

const updateChartFromStream = (tickData, periodConfig) => {
  if (!series || !lastCandle) return;

  let targetTime = tickData.time;

  if (periodConfig.isCustom) {
    // 2m 对齐逻辑
    const periodSeconds = periodConfig.mergeCount * 60;
    targetTime = tickData.time - (tickData.time % periodSeconds);
  }

  if (targetTime === lastCandle.time) {
    // 更新当前 K 线
    const updatedCandle = {
      time: targetTime,
      open: lastCandle.open,
      close: tickData.close,
      high: Math.max(lastCandle.high, tickData.high),
      low: Math.min(lastCandle.low, tickData.low),
    };
    lastCandle = updatedCandle;
    series.update(updatedCandle);
  } else if (targetTime > lastCandle.time) {
    // 新增 K 线
    const newCandle = {
      time: targetTime,
      open: tickData.open,
      high: tickData.high,
      low: tickData.low,
      close: tickData.close,
    };
    lastCandle = newCandle;
    series.update(newCandle);
  }
};

// --- 初始化与切换逻辑 ---
const changePeriod = async (period) => {
  currentPeriodKey.value = period.key;
  
  // 1. 使用 WS API 请求历史数据
  const data = await fetchHistoryData(period);
  
  if (series && data.length > 0) {
    series.setData(data);
    lastCandle = data[data.length - 1];
    currentPrice.value = lastCandle.close.toFixed(2);
    chart.timeScale().fitContent();
    
    // 2. 启动 Stream WS 接收推送
    startStreamSocket(period);
  }
};

const initChart = () => {
  chart = createChart(chartContainer.value, {
    layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#d1d4dc' },
    grid: { vertLines: { color: '#242832' }, horzLines: { color: '#242832' } },
    width: chartContainer.value.clientWidth,
    height: 500,
    timeScale: { timeVisible: true, secondsVisible: false },
  });

  series = chart.addCandlestickSeries({
    upColor: '#0ECB81', downColor: '#F6465D',
    borderVisible: false, wickUpColor: '#0ECB81', wickDownColor: '#F6465D',
  });

  // 初始化：先建立连接，再请求数据
  initApiSocket().then(() => {
    changePeriod(periods[0]);
  });

  window.addEventListener('resize', handleResize);
};

const handleResize = () => {
  if (chart) chart.applyOptions({ width: chartContainer.value.clientWidth });
};

onMounted(initChart);

onUnmounted(() => {
  if (apiSocket) apiSocket.close();
  if (streamSocket) streamSocket.close();
  window.removeEventListener('resize', handleResize);
  if (chart) chart.remove();
});
</script>

<style scoped>
.chart-wrapper {
  display: flex;
  flex-direction: column;
  background: #131722;
  padding: 10px;
  border-radius: 8px;
  font-family: sans-serif;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  margin-bottom: 10px;
  align-items: center;
}

.symbol-info {
  display: flex;
  align-items: center;
  gap: 10px;
  color: white;
}

.price {
  font-family: 'Roboto', monospace;
  font-size: 16px;
  font-weight: bold;
}

.text-up { color: #0ECB81; }
.text-down { color: #F6465D; }

.status {
  font-size: 10px;
  padding: 2px 5px;
  border-radius: 3px;
  color: #fff;
  min-width: 50px;
  text-align: center;
}
.status-live { background-color: #0ECB81; }
.status-loading { background-color: #F0B90B; }
.status-offline { background-color: #555; }

.periods { display: flex; gap: 4px; }
button {
  background: transparent; border: none; color: #707a8a;
  cursor: pointer; padding: 4px 10px; border-radius: 4px;
  font-size: 13px; transition: 0.2s;
}
button:hover { background: #2a2e39; color: #f0f3fa; }
button.active { color: #131722; background: #f0b90b; font-weight: bold; }
.chart-container { width: 100%; height: 500px; }
</style>