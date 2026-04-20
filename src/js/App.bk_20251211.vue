<template>
  <div class="app-layout">
    <div class="sidebar">
      <div class="sidebar-header">
        <div class="market-toggle">
          <button 
            v-for="type in marketTypes" 
            :key="type.value"
            :class="{ active: currentMarketType === type.value }"
            @click="changeMarketType(type.value)"
          >
            {{ type.label }}
          </button>
        </div>
        <input type="text" v-model="searchQuery" placeholder="搜索币种..." class="search-input" />
      </div>
      
      <div class="list-header">
        <div @click="setSort('symbol')" class="col-name">币种 <span class="sort-icon">{{ getSortIcon('symbol') }}</span></div>
        <div @click="setSort('price')" class="col-price">最新价 <span class="sort-icon">{{ getSortIcon('price') }}</span></div>
        <div @click="setSort('change')" class="col-change">涨跌 <span class="sort-icon">{{ getSortIcon('change') }}</span></div>
        <div @click="setSort('volume')" class="col-vol">成交额 <span class="sort-icon">{{ getSortIcon('volume') }}</span></div>
      </div>

      <div class="coin-list">
        <div v-if="isListLoading" class="loading-text">加载行情中...</div>
        <div 
          v-else
          v-for="coin in sortedCoinList" 
          :key="coin.symbol"
          class="coin-item" 
          :class="{ active: currentSymbol === coin.symbol }"
          @click="changeSymbol(coin.symbol)"
        >
          <div class="col-name">
            <span class="base-asset">{{ coin.base }}</span>
            <span class="quote-asset">/{{ coin.quote }}</span>
          </div>
          <div class="col-price" :class="getColor(coin.changePercent)">{{ formatPrice(coin.price) }}</div>
          <div class="col-change" :class="getColor(coin.changePercent)">{{ coin.changePercent }}%</div>
          <div class="col-vol">{{ formatVolume(coin.volume) }}</div>
        </div>
      </div>
    </div>

    <div class="main-content">
      <div class="toolbar header-bar">
        <div class="left-group">
          <div class="symbol-title">{{ currentSymbol }}</div>
          <div class="period-group">
            <button
              v-for="p in filteredPeriods"
              :key="p.key"
              :class="{ active: currentPeriodKey === p.key }"
              @click="changePeriod(p)"
            >
              {{ p.label }}
            </button>
          </div>
        </div>
        <div class="right-group">
           <div class="control-item">
             <label class="checkbox-label">
               <input type="checkbox" v-model="showPeaks" @change="handlePeaksToggle"> 
               <span>高低点</span>
             </label>
           </div>
           
           <div class="control-item" v-if="showPeaks">
             <label class="checkbox-label" style="margin-left: 5px;">
               <input type="checkbox" v-model="showTrendLines" @change="updateTrendLineVisibility"> 
               <span>趋势线</span>
             </label>
           </div>
           
           <div class="control-item" v-if="showPeaks">
               <input type="number" v-model.number="peakThreshold" step="0.1" min="0.01" @change="triggerPeakCalculation" class="small-input" title="阈值%">
           </div>

           <div class="indicator-group">
             <label class="checkbox-label" title="成交量">
               <input type="checkbox" v-model="showVolume" @change="handleSubChartToggle"> 
               <span>Vol</span>
             </label>
             <label class="checkbox-label" title="成交笔数 (Trade Count)">
               <input type="checkbox" v-model="showTradeCount" @change="handleSubChartToggle"> 
               <span>Count</span>
             </label>
             <label class="checkbox-label" title="主动买入量 (Base Asset)">
               <input type="checkbox" v-model="showTakerBase" @change="handleSubChartToggle"> 
               <span>BuyBase</span>
             </label>
             <label class="checkbox-label" title="主动买入金额 (Quote Asset)">
               <input type="checkbox" v-model="showTakerQuote" @change="handleSubChartToggle"> 
               <span>BuyQuote</span>
             </label>
           </div>
           
           <span v-if="isCalculating" class="status status-calculating">计算中...</span>
           <span v-if="isLoadingChart" class="status status-loading">加载中...</span>
           <span class="status" :class="getStatusClass(wsState)">{{ wsStateText }}</span>
        </div>
      </div>

      <div class="chart-wrapper">
        <div ref="chartContainer" class="chart-container"></div>
        <div class="floating-legend">
          <div class="legend-row">
            <span class="l-label">O</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.open }}</span>
            <span class="l-label">H</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.high }}</span>
            <span class="l-label">L</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.low }}</span>
            <span class="l-label">C</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.close }}</span>
            <span class="l-label">涨跌</span><span class="l-val" :class="candleInfo.color">{{ candleInfo.changeP }}%</span>
          </div>
          <div class="legend-row sub-legends">
            <span v-if="showVolume">Vol: <span class="l-val">{{ formatVolume(candleInfo.volume) }}</span></span>
            <span v-if="showTradeCount">Count: <span class="l-val" style="color:#a485ff">{{ formatVolume(candleInfo.tradeCount) }}</span></span>
            <span v-if="showTakerBase">BuyBase: <span class="l-val" style="color:#2962ff">{{ formatVolume(candleInfo.takerBase) }}</span></span>
            <span v-if="showTakerQuote">BuyQuote: <span class="l-val" style="color:#ff6d00">{{ formatVolume(candleInfo.takerQuote) }}</span></span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { createChart, ColorType, CrosshairMode } from 'lightweight-charts';
// 引入 Web Worker (请确保 js/peak.worker.js 文件存在)
import PeakWorker from './js/peak.worker.js?worker';

// --- 配置常量 ---
const MARKET_CONFIG = {
  spot: {
    type: 'spot',
    apiPrefix: 'https://api.binance.com/api/v3',
    wsApi: 'wss://ws-api.binance.com:443/ws-api/v3',
    wsStream: 'wss://stream.binance.com:9443/ws',
  },
  future: {
    type: 'future',
    apiPrefix: 'https://fapi.binance.com/fapi/v1',
    restKlines: 'https://fapi.binance.com/fapi/v1/klines',
    wsStream: 'wss://fstream.binance.com/ws',
  }
};

// 【修改点】增加 1s 周期，并标记 supportedMarkets
const periods = [
  { label: '1秒', key: '1s', binanceParam: '1s', supportedMarkets: ['spot'] }, // 1s 仅支持现货
  { label: '1分', key: '1m', binanceParam: '1m', supportedMarkets: ['spot', 'future'] },
  { label: '5分', key: '5m', binanceParam: '5m', supportedMarkets: ['spot', 'future'] },
  { label: '15分', key: '15m', binanceParam: '15m', supportedMarkets: ['spot', 'future'] },
  { label: '1小时', key: '1h', binanceParam: '1h', supportedMarkets: ['spot', 'future'] },
  { label: '4小时', key: '4h', binanceParam: '4h', supportedMarkets: ['spot', 'future'] },
  { label: '日线', key: '1d', binanceParam: '1d', supportedMarkets: ['spot', 'future'] },
];

const marketTypes = [
  { label: '现货', value: 'spot' },
  { label: 'U本位合约', value: 'future' }
];

// --- 状态变量 ---
const chartContainer = ref(null);
let chart = null;
let candlestickSeries = null;
// Series 变量组
let volumeSeries = null;
let tradeCountSeries = null;
let takerBaseSeries = null;
let takerQuoteSeries = null;

let trendSeriesPool = [];
let apiSocket = null; 
let streamSocket = null; 
let activeRequestId = 0;
const requestResolvers = new Map();

// 列表状态
const coinList = ref([]);
const isListLoading = ref(false);
const searchQuery = ref('');
const sortKey = ref('volume');
const sortDesc = ref(true);

// 图表状态
const currentMarketType = ref('spot');
const currentSymbol = ref('BTCUSDT');
const currentPeriodKey = ref('15m'); // 默认还是 15m
const wsState = ref('disconnected');
const isLoadingChart = ref(false);

// 副图显示开关
const showVolume = ref(true);
const showTradeCount = ref(false);
const showTakerBase = ref(false);
const showTakerQuote = ref(false);

let allData = [];
let lastCandle = null;

// Worker & 高低点相关状态
const showPeaks = ref(false); 
const showTrendLines = ref(false); 
const peakThreshold = ref(1.0); 
const isCalculating = ref(false);
let peakWorker = null;
let debounceTimer = null; 

// 悬浮详情信息状态
const candleInfo = ref({
  open: '--', high: '--', low: '--', close: '--',
  change: '--', changeP: '--', color: '',
  volume: '--', tradeCount: '--', takerBase: '--', takerQuote: '--'
});

// --- 计算属性 / 工具函数 ---
const wsStateText = computed(() => wsState.value === 'connected' ? '实时' : '离线');
const getStatusClass = (s) => s === 'connected' ? 'status-live' : 'status-offline';
const getColor = (val) => val >= 0 ? 'text-up' : 'text-down';
const formatPrice = (p) => p < 1 ? p.toFixed(4) : p.toFixed(2);
const formatVolume = (val) => {
  if (val === '--') return '--';
  if (val >= 100000000) return (val / 100000000).toFixed(2) + '亿';
  if (val >= 10000) return (val / 10000).toFixed(2) + '万';
  if(typeof(val) == 'number') return val.toFixed(0);
  return val
};

// 过滤周期列表：根据当前市场类型决定显示哪些周期
const filteredPeriods = computed(() => {
    return periods.filter(p => p.supportedMarkets.includes(currentMarketType.value));
});

const sortedCoinList = computed(() => {
  let list = coinList.value.filter(c => c.symbol.includes(searchQuery.value.toUpperCase()));
  list.sort((a, b) => {
    let valA = a[sortKey.value], valB = b[sortKey.value];
    if (sortKey.value !== 'symbol') { valA = parseFloat(valA); valB = parseFloat(valB); }
    if (valA < valB) return sortDesc.value ? 1 : -1;
    if (valA > valB) return sortDesc.value ? -1 : 1;
    return 0;
  });
  return list;
});
const getSortIcon = (key) => sortKey.value !== key ? '⬍' : sortDesc.value ? '⬇' : '⬆';
const setSort = (key) => {
  if (sortKey.value === key) sortDesc.value = !sortDesc.value;
  else { sortKey.value = key; sortDesc.value = true; }
};

// --- Worker 逻辑 ---
const initWorker = () => {
    if (peakWorker) return;
    peakWorker = new PeakWorker();
    peakWorker.onmessage = (e) => {
        isCalculating.value = false;
        const { type, peaks, valleys, lines, message } = e.data;
        if (type === 'success') {
            updatePeakMarkers(peaks, valleys);
            if (showTrendLines.value && lines && lines.length > 0) drawMultipleTrendLines(lines);
            else clearTrendLines();
        } else console.error('Worker Error:', message);
    };
};

const triggerPeakCalculation = () => {
    if (!showPeaks.value || allData.length < 10) {
        if (candlestickSeries) candlestickSeries.setMarkers([]);
        clearTrendLines();
        return;
    }
    if (!peakWorker) initWorker();
    isCalculating.value = true;
    const times = allData.map(d => d.time);
    const highs = allData.map(d => d.high);
    const lows = allData.map(d => d.low);
    peakWorker.postMessage({
        times: times, highs: highs, lows: lows,
        threshold: peakThreshold.value / 100, minDist: 10, type: 'calculate'
    });
};

const debouncedPeakCalculation = () => {
  if (!showPeaks.value) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { triggerPeakCalculation(); }, 500); 
};

const handlePeaksToggle = () => { showPeaks.value ? triggerPeakCalculation() : (candlestickSeries?.setMarkers([]), clearTrendLines()); };
const updateTrendLineVisibility = () => { showTrendLines.value ? triggerPeakCalculation() : clearTrendLines(); };

// --- 图表绘制逻辑 ---
const updatePeakMarkers = (peakIndexes, valleyIndexes) => {
    if (!candlestickSeries) return;
    const markers = [];
    peakIndexes.forEach(idx => { if (allData[idx]) markers.push({ time: allData[idx].time, position: 'aboveBar', color: '#e91e63', shape: 'arrowDown', text: 'Top', size: 1 }); });
    valleyIndexes.forEach(idx => { if (allData[idx]) markers.push({ time: allData[idx].time, position: 'belowBar', color: '#2196F3', shape: 'arrowUp', text: 'Bot', size: 1 }); });
    markers.sort((a, b) => a.time - b.time);
    candlestickSeries.setMarkers(markers);
};

const clearTrendLines = () => {
    if (!chart) return;
    trendSeriesPool.forEach(series => chart.removeSeries(series));
    trendSeriesPool = [];
};

const drawMultipleTrendLines = (linesData) => {
    if (!chart) return;
    while (trendSeriesPool.length > linesData.length) {
        const series = trendSeriesPool.pop();
        chart.removeSeries(series);
    }
    linesData.forEach((lineObj, index) => {
        let series;
        if (index < trendSeriesPool.length) series = trendSeriesPool[index];
        else {
            series = chart.addLineSeries({ lineWidth: 1, crosshairMarkerVisible: false, lastValueVisible: false, priceLineVisible: false });
            trendSeriesPool.push(series);
        }
        series.applyOptions({ color: lineObj.type === 'resistance' ? '#F6465D' : '#0ECB81', lineStyle: 0, lineWidth: 1 });
        series.setData(lineObj.data);
    });
};

// --- K线数据获取 ---
const fetchHistoryData = async (periodConfig, endTime = null) => {
  try {
    isLoadingChart.value = true;
    const config = MARKET_CONFIG[currentMarketType.value];
    const limit = 500;
    const interval = periodConfig.binanceParam; 
    let rawData = [];

    const params = { symbol: currentSymbol.value, interval: interval, limit: limit };
    if (endTime) params.endTime = endTime * 1000 - 1;

    if (config.type === 'future') {
      let url = `${config.restKlines}?symbol=${params.symbol}&interval=${params.interval}&limit=${params.limit}`;
      if (params.endTime) url += `&endTime=${params.endTime}`;
      const res = await fetch(url);
      rawData = await res.json();
    } else {
      rawData = await sendApiRequest('klines', params);
    }

    if (!rawData || !Array.isArray(rawData)) return [];
    
    // 解析数据
    let formattedData = rawData.map(item => {
      const open = parseFloat(item[1]), close = parseFloat(item[4]);
      const color = close >= open ? 'rgba(14, 203, 129, 0.5)' : 'rgba(246, 70, 93, 0.5)';
      return {
        time: item[0] / 1000,
        open, high: parseFloat(item[2]), low: parseFloat(item[3]), close,
        value: parseFloat(item[5]),
        color: color,
        tradeCount: parseFloat(item[8]),
        takerBase: parseFloat(item[9]),
        takerQuote: parseFloat(item[10])
      };
    });
    return formattedData;
  } catch (e) {
    console.error(e);
    return [];
  } finally {
    isLoadingChart.value = false;
  }
};

// --- 初始化图表 ---
const initChart = () => {
  if (chart) return;

  chart = createChart(chartContainer.value, {
    layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#d1d4dc' },
    grid: { vertLines: { color: '#242832' }, horzLines: { color: '#242832' } },
    width: chartContainer.value.clientWidth,
    height: chartContainer.value.clientHeight,
    crosshair: { mode: CrosshairMode.Normal },
    // 默认开启 timeVisible，具体 secondsVisible 由 changePeriod 控制
    timeScale: { timeVisible: true, secondsVisible: false }, 
  });

  candlestickSeries = chart.addCandlestickSeries({
    upColor: '#0ECB81', downColor: '#F6465D',
    borderVisible: false, wickUpColor: '#0ECB81', wickDownColor: '#F6465D',
  });

  // 初始化副图 Series
  volumeSeries = chart.addHistogramSeries({ color: '#26a69a', priceFormat: { type: 'volume' }, priceScaleId: 'volume' });
  tradeCountSeries = chart.addHistogramSeries({ color: '#a485ff', priceFormat: { type: 'volume' }, priceScaleId: 'trade-count', visible: false });
  takerBaseSeries = chart.addHistogramSeries({ color: '#2962ff', priceFormat: { type: 'volume' }, priceScaleId: 'taker-base', visible: false });
  takerQuoteSeries = chart.addHistogramSeries({ color: '#ff6d00', priceFormat: { type: 'volume' }, priceScaleId: 'taker-quote', visible: false });

  chart.subscribeCrosshairMove(param => {
    if (param.time) {
      const kData = param.seriesData.get(candlestickSeries);
      if (kData) updateTooltip(kData);
    } else {
      if (lastCandle) updateTooltip(lastCandle);
    }
  });

  chart.timeScale().subscribeVisibleLogicalRangeChange(handleLoadMore);
  window.addEventListener('resize', handleResize);
};

const handleSubChartToggle = () => {
  if (!chart) return;
  volumeSeries.applyOptions({ visible: showVolume.value });
  tradeCountSeries.applyOptions({ visible: showTradeCount.value });
  takerBaseSeries.applyOptions({ visible: showTakerBase.value });
  takerQuoteSeries.applyOptions({ visible: showTakerQuote.value });

  const panes = [];
  if (showVolume.value) panes.push('volume');
  if (showTradeCount.value) panes.push('trade-count');
  if (showTakerBase.value) panes.push('taker-base');
  if (showTakerQuote.value) panes.push('taker-quote');

  const paneCount = panes.length;
  let subChartHeight = 0.15;
  if (paneCount > 3) subChartHeight = 0.12; 
  
  const totalSubHeight = paneCount * subChartHeight;
  
  chart.priceScale('right').applyOptions({
    scaleMargins: { top: 0.1, bottom: totalSubHeight }
  });

  panes.forEach((scaleId, index) => {
    const countBelow = (paneCount - 1) - index;
    const marginBottom = countBelow * subChartHeight;
    const marginTop = 1 - (marginBottom + subChartHeight);
    chart.priceScale(scaleId).applyOptions({
      scaleMargins: { top: marginTop, bottom: marginBottom }
    });
  });
};

const sendApiRequest = async (method, params) => {
  const config = MARKET_CONFIG.spot;
  if (!apiSocket || apiSocket.readyState !== WebSocket.OPEN) {
    await new Promise((resolve) => {
      apiSocket = new WebSocket(config.wsApi);
      apiSocket.onopen = resolve;
      apiSocket.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.id && requestResolvers.has(msg.id)) {
          const { resolve: r } = requestResolvers.get(msg.id);
          r(msg.result);
          requestResolvers.delete(msg.id);
        }
      };
    });
  }
  return new Promise((resolve) => {
    const id = `req-${++activeRequestId}`;
    requestResolvers.set(id, { resolve });
    apiSocket.send(JSON.stringify({ id, method, params }));
  });
};

const startStream = () => {
  if (streamSocket) streamSocket.close();
  
  const config = MARKET_CONFIG[currentMarketType.value];
  const period = periods.find(p => p.key === currentPeriodKey.value);
  const symbol = currentSymbol.value.toLowerCase();
  const streamInterval = period.binanceParam; 
  
  // 对于 1s 周期，Binance Spot WS 支持 <symbol>@kline_1s
  streamSocket = new WebSocket(`${config.wsStream}/${symbol}@kline_${streamInterval}`);
  wsState.value = 'connecting';
  
  streamSocket.onopen = () => wsState.value = 'connected';
  streamSocket.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.e !== 'kline') return;
    updateChart(msg.k); 
  };
  streamSocket.onclose = () => wsState.value = 'disconnected';
};

const updateChart = (k) => {
  if (allData.length === 0) return;

  const tick = {
    time: k.t / 1000,
    open: parseFloat(k.o), high: parseFloat(k.h), low: parseFloat(k.l), close: parseFloat(k.c),
    value: parseFloat(k.v),
    color: parseFloat(k.c) >= parseFloat(k.o) ? 'rgba(14, 203, 129, 0.5)' : 'rgba(246, 70, 93, 0.5)',
    tradeCount: parseFloat(k.n),
    takerBase: parseFloat(k.V),
    takerQuote: parseFloat(k.Q)
  };

  const lastItem = allData[allData.length - 1];
  // 1s 周期下，时间戳变化很快，Lightweight Charts 可以处理浮点数时间，但通常建议整数
  const isNew = tick.time > lastItem.time;
  const updateData = isNew ? tick : { ...lastItem, ...tick, high: Math.max(lastItem.high, tick.high), low: Math.min(lastItem.low, tick.low) };
  
  if (isNew) allData.push(updateData);
  else allData[allData.length - 1] = updateData;
  
  candlestickSeries.update(updateData);
  volumeSeries.update(updateData);
  tradeCountSeries.update({ time: updateData.time, value: updateData.tradeCount });
  takerBaseSeries.update({ time: updateData.time, value: updateData.takerBase });
  takerQuoteSeries.update({ time: updateData.time, value: updateData.takerQuote });

  lastCandle = updateData;
  updateTooltip(updateData);

  if (showPeaks.value) debouncedPeakCalculation();
};

const handleLoadMore = async () => {
  if (isLoadingChart.value || allData.length === 0) return;
  const logicalRange = chart.timeScale().getVisibleLogicalRange();
  if (logicalRange && logicalRange.from < 10) {
    const period = periods.find(p => p.key === currentPeriodKey.value);
    const oldest = allData[0].time;
    const more = await fetchHistoryData(period, oldest);
    if (more.length) {
      allData = [...more, ...allData];
      candlestickSeries.setData(allData);
      volumeSeries.setData(allData);
      tradeCountSeries.setData(allData.map(d => ({ time: d.time, value: d.tradeCount })));
      takerBaseSeries.setData(allData.map(d => ({ time: d.time, value: d.takerBase })));
      takerQuoteSeries.setData(allData.map(d => ({ time: d.time, value: d.takerQuote })));
      
      if (showPeaks.value) triggerPeakCalculation();
    }
  }
};

const fetchTickerList = async () => {
  isListLoading.value = true;
  try {
    const config = MARKET_CONFIG[currentMarketType.value];
    const url = `${config.apiPrefix}/ticker/24hr`;
    const res = await fetch(url);
    const data = await res.json();
    const formatted = data
      .filter(item => item.symbol.endsWith('USDT'))
      .map(item => ({
        symbol: item.symbol, base: item.symbol.replace('USDT', ''), quote: 'USDT',
        price: parseFloat(item.lastPrice),
        changePercent: parseFloat(item.priceChangePercent).toFixed(2),
        volume: parseFloat(item.quoteVolume),
      }));
    coinList.value = formatted;
  } catch (e) { console.error("Fetch Ticker Error", e); } finally { isListLoading.value = false; }
};

const handleResize = () => { if (chart) chart.applyOptions({ width: chartContainer.value.clientWidth, height: chartContainer.value.clientHeight }); };

const reloadChart = async () => {
  [candlestickSeries, volumeSeries, tradeCountSeries, takerBaseSeries, takerQuoteSeries].forEach(s => s && s.setData([]));
  candlestickSeries?.setMarkers([]); 
  clearTrendLines();
  allData = [];
  
  const period = periods.find(p => p.key === currentPeriodKey.value);
  const data = await fetchHistoryData(period);
  if (data.length) {
    allData = data;
    candlestickSeries.setData(data);
    volumeSeries.setData(data);
    tradeCountSeries.setData(data.map(d => ({ time: d.time, value: d.tradeCount })));
    takerBaseSeries.setData(data.map(d => ({ time: d.time, value: d.takerBase })));
    takerQuoteSeries.setData(data.map(d => ({ time: d.time, value: d.takerQuote })));

    chart.timeScale().fitContent();
    lastCandle = data[data.length - 1];
    updateTooltip(lastCandle);
    handleSubChartToggle();
    if (showPeaks.value) triggerPeakCalculation();
    startStream();
  }
};

const changeMarketType = (val) => { 
    currentMarketType.value = val; 
    // 如果切换到合约模式且当前是 1s，重置为 15m
    if (val === 'future' && currentPeriodKey.value === '1s') {
        currentPeriodKey.value = '15m';
    }
    fetchTickerList(); 
    reloadChart(); 
};
const changeSymbol = (symbol) => { currentSymbol.value = symbol; reloadChart(); };

// 【修改点】切换周期时，设置是否显示秒级时间
const changePeriod = (p) => { 
    currentPeriodKey.value = p.key; 
    
    // 如果是 1s 周期，开启 secondsVisible
    if (chart) {
        chart.timeScale().applyOptions({
            secondsVisible: p.key === '1s'
        });
    }

    reloadChart(); 
};

const updateTooltip = (k) => {
  const change = k.close - k.open;
  const changeP = (change / k.open) * 100;
  const isUp = change >= 0;
  candleInfo.value = {
    open: k.open.toFixed(2), high: k.high.toFixed(2), low: k.low.toFixed(2), close: k.close.toFixed(2),
    change: change.toFixed(2), changeP: changeP.toFixed(2), 
    color: isUp ? 'text-up' : 'text-down',
    volume: k.value,
    tradeCount: k.tradeCount,
    takerBase: k.takerBase,
    takerQuote: k.takerQuote
  };
};

onMounted(() => {
  initWorker();
  initChart();
  fetchTickerList();
  reloadChart();
});

onUnmounted(() => {
  if (peakWorker) peakWorker.terminate();
  if (streamSocket) streamSocket.close();
  if (apiSocket) apiSocket.close();
  if (chart) chart.remove();
  window.removeEventListener('resize', handleResize);
});
</script>

<style scoped>
.app-layout { display: flex; height: 100vh; background: #131722; color: #d1d4dc; font-family: -apple-system, sans-serif; overflow: hidden; }
.sidebar { width: 320px; display: flex; flex-direction: column; border-right: 1px solid #2a2e39; background: #171b26; }
.sidebar-header { padding: 10px; }
.market-toggle { display: flex; background: #2a2e39; border-radius: 4px; margin-bottom: 8px; padding: 2px; }
.market-toggle button { flex: 1; background: transparent; border: none; color: #848e9c; padding: 6px; cursor: pointer; border-radius: 4px; }
.market-toggle button.active { background: #474d57; color: #fff; font-weight: bold; }
.search-input { width: 100%; background: #2a2e39; border: 1px solid #474d57; color: #fff; padding: 6px 10px; border-radius: 4px; outline: none; box-sizing: border-box; }
.list-header { display: flex; padding: 8px 10px; font-size: 12px; color: #848e9c; border-bottom: 1px solid #2a2e39; cursor: pointer; }
.coin-list { flex: 1; overflow-y: auto; }
.coin-list::-webkit-scrollbar { width: 6px; }
.coin-list::-webkit-scrollbar-thumb { background: #2a2e39; border-radius: 3px; }
.coin-item { display: flex; padding: 10px; cursor: pointer; border-bottom: 1px solid #1e232d; font-size: 13px; }
.coin-item:hover { background: #1e232d; }
.coin-item.active { background: #2a2e39; }
.col-name { flex: 1.2; display: flex; align-items: center; }
.col-price { flex: 1; text-align: right; }
.col-change { flex: 1; text-align: right; }
.col-vol { flex: 1.2; text-align: right; color: #848e9c; }
.base-asset { color: #fff; font-weight: bold; }
.quote-asset { color: #848e9c; font-size: 11px; }
.sort-icon { font-size: 10px; margin-left: 2px; }
.main-content { flex: 1; display: flex; flex-direction: column; position: relative; }
.toolbar { height: 48px; display: flex; justify-content: space-between; align-items: center; padding: 0 16px; border-bottom: 1px solid #2a2e39; background: #131722; }
.symbol-title { font-size: 18px; font-weight: bold; margin-right: 20px; color: #fff; }
.period-group button { background: transparent; border: none; color: #848e9c; margin-right: 10px; cursor: pointer; padding: 4px 8px; border-radius: 4px; }
.period-group button:hover { color: #fff; }
.period-group button.active { color: #F0B90B; background: #2a2e39; }
.chart-wrapper { flex: 1; position: relative; }
.chart-container { width: 100%; height: 100%; }
.floating-legend { position: absolute; left: 12px; top: 12px; z-index: 2; font-size: 12px; font-family: monospace; pointer-events: none; }
.legend-row { display: flex; gap: 12px; margin-bottom: 4px; }
.sub-legends { gap: 15px; color: #848e9c; } 
.l-label { color: #848e9c; margin-right: 2px; }
.l-val { font-weight: bold; }
.text-up { color: #0ECB81; }
.text-down { color: #F6465D; }
.status-live { color: #0ECB81; }
.status-offline { color: #848e9c; }
.loading-text { text-align: center; padding: 20px; color: #848e9c; }
.left-group, .right-group { display: flex; align-items: center; gap: 15px; }
.indicator-group { display: flex; gap: 10px; border-left: 1px solid #2a2e39; padding-left: 10px; }
.control-item { display: flex; align-items: center; }
.checkbox-label { font-size: 13px; display: flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; color: #b2b5be; }
.checkbox-label:hover { color: #fff; }
.small-input { width: 40px; background: #2a2e39; border: 1px solid #474d57; color: #fff; border-radius: 4px; padding: 2px 5px; outline: none; }
.status { font-size: 12px; }
.status-loading { color: #F0B90B; }
.status-calculating { color: #2196F3; animation: pulse 1s infinite; }
@keyframes pulse {
  0% { opacity: 0.6; }
  50% { opacity: 1; }
  100% { opacity: 0.6; }
}
</style>