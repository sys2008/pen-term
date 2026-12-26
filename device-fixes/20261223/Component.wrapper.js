import orig from './Component947.js';
import term from 'term';

// PenTerm 9.4.7 修复包装层（保留原字节码的旋转/PTY/SSH/历史/常用实现）：
// 1) 实测框架派发给终端画面元素的 pageX/pageY 已经是相对画面元素的局部坐标
//    （顶部 28px 已扣除），原 evPoint 再减 TOP_BAR_H 会让点击整体上移约两行。
//    这里直接使用事件坐标，不再二次减顶栏高度。
// 2) 该框架里 text 的 flex:1 不生效，文字宽度变化会推动后面的按钮；原顶栏/SSH 底部
//    按钮也没有 padding/背景，命中区只有字形。这里固定各区域宽度、给按钮补背景与
//    padding，并把按钮排到屏幕右侧，保证位置稳定、命中区足够大。
// 3) 原 openKeyboard 会被 _suppressClick 吞掉滑动后的第一次点击，这里清除该标志。
// 4) 系统键盘关闭/取消（editConfirmed=false）时原回调仍会发送/填入文本并遗留
//    _kbTarget；这里识别未确认回调，忽略文本并清理目标字段。
// 5) 90°/270°（tall）终端列数由 24 增为 28（192→224px），铺满底部空出的
//    33px；快捷键条展开时按剩余高度动态选列数/行数，避免溢出屏幕。
// 6) 0°/180° 展开快捷键条时把 VT 行数从 9 调到 10，并让两条快捷键栏填满底部；
//    面板展开时按剩余高度减少每页行数，避免底部翻页栏被挤出可视区。

var wrapped = {};
for (var k in orig) wrapped[k] = orig[k];

wrapped.data = function () {
  return orig.data.call(this);
};

wrapped.methods = {};
for (var m in orig.methods) wrapped.methods[m] = orig.methods[m];

function wrapClippedText(h, data, children, width, height, extraOuter) {
  var st = data.staticStyle || {};
  var outerStyle = {
    width: width + 'px',
    height: height + 'px',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  };
  if (extraOuter) {
    for (var k in extraOuter) outerStyle[k] = extraOuter[k];
  }
  var innerStyle = {
    color: st.color,
    fontSize: st.fontSize,
    width: width + 'px',
    lines: 1,
    textOverflow: 'ellipsis',
  };
  return h('div', { staticStyle: outerStyle }, [
    h('text', { staticStyle: innerStyle }, children),
  ]);
}

function hasExplicitUnconfirmed(args) {
  var sawTrue = false;
  var sawFalse = false;
  function scan(x, depth) {
    if (depth > 4 || x === undefined || x === null) return;
    if (typeof x === 'string') {
      var s = x.trim();
      if (s.charAt(0) === '{' || s.charAt(0) === '[') {
        try { scan(JSON.parse(s), depth + 1); } catch (e) {}
      }
      return;
    }
    if (Array.isArray(x)) {
      for (var i = 0; i < x.length; i++) scan(x[i], depth + 1);
      return;
    }
    if (typeof x === 'object') {
      if (x.editConfirmed === true || x.confirmed === true) sawTrue = true;
      if (x.editConfirmed === false || x.confirmed === false ||
          x.editCanceled === true || x.canceled === true) sawFalse = true;
      if (x.data !== undefined) scan(x.data, depth + 1);
    }
  }
  scan(args, 0);
  return sawFalse && !sawTrue;
}

// 90°/270° 模式：每列 8px；按 287px 根高度和快捷键条是否展开动态选列数。
// 不展开：floor((287-28-34)/8)=28 列（224px，填满原先空出的 33px）。
// 展开：floor((287-28-34-52)/8)=21 列（168px，避免快捷键条被挤出屏幕）。
wrapped.methods.cols = function () {
  if (this.isTall && this.isTall()) return this.showKeys ? 21 : 28;
  return orig.methods.cols.call(this);
};

wrapped.methods.viewH = function () {
  if (this.isTall && this.isTall()) return this.cols() * 8;
  return orig.methods.viewH.call(this);
};

// 0°/180° 展开快捷键条时用 10 行（160px），配合 32px 的两行快捷键栏铺满屏幕。
wrapped.methods.layout = function () {
  var tall = this.isTall && this.isTall();
  this.rows = this.showKeys ? (tall ? 9 : 10) : 14;
  if (this.sid) {
    try {
      var c = this.cols();
      var r = this.effRows();
      term.vtResize(this.sid, c, r);
      term.resize(this.sid, c, r);
    } catch (e) {}
  }
  this.tick(true);
};

// 取消顶栏高度的二次扣除：事件坐标已是终端画面局部坐标。
wrapped.methods.evPoint = function (e) {
  try {
    var list = (e && (e.touches || e.changedTouches)) || null;
    var t = (list && list.length) ? list[0] : e;
    if (!t) return null;
    var x = null;
    var y = null;
    if (typeof t.offsetX === 'number' && typeof t.offsetY === 'number') {
      x = t.offsetX;
      y = t.offsetY;
    } else {
      if (typeof t.clientX === 'number') x = t.clientX;
      else if (typeof t.pageX === 'number') x = t.pageX;
      else if (typeof t.x === 'number') x = t.x;
      if (typeof t.clientY === 'number') y = t.clientY;
      else if (typeof t.pageY === 'number') y = t.pageY;
      else if (typeof t.y === 'number') y = t.y;
    }
    if (typeof x !== 'number' || typeof y !== 'number') return null;
    return { x: x, y: y };
  } catch (err) {
    return null;
  }
};

// 滑动终端后会设置 _suppressClick；终端画面本身没有 click 回调，
// 不应吞掉下一次输入框/键盘/面板按钮的第一次点击。
wrapped.methods.openKeyboard = function (prefill) {
  this._suppressClick = false;
  return orig.methods.openKeyboard.call(this, prefill);
};

wrapped.methods.openKeyboardFor = function (key) {
  this._inputBeforeKb = this.input;
  return orig.methods.openKeyboardFor.call(this, key);
};

wrapped.methods.onEditFinished = function (args) {
  if (hasExplicitUnconfirmed(args)) {
    var wasTarget = this._kbTarget;
    this._kbTarget = null;
    this._suppressClick = false;
    if (wasTarget && this._inputBeforeKb !== undefined) {
      this.input = this._inputBeforeKb;
    }
    this._inputBeforeKb = undefined;
    try { console.warn('[term-ui] 键盘已取消/关闭，忽略未确认文本'); } catch (e) {}
    return;
  }
  var r = orig.methods.onEditFinished.call(this, args);
  this._inputBeforeKb = undefined;
  return r;
};

// 面板可用高度 = viewH - 标题26 - 翻页栏24；每行20px。快捷键条展开时自动减页行数，
// 避免历史/常用面板底部翻页栏溢出。
function syncPageRows(self) {
  var maxRows = Math.floor((self.viewH() - 26 - 24) / 20);
  if (maxRows < 1) maxRows = 1;
  var pr = Math.min(7, maxRows);
  self.pageRows = pr;
  if (self.panel && self.pageTotal) {
    try {
      var total = self.pageTotal();
      if (total > 0 && self.page >= total) self.page = total - 1;
    } catch (e) {}
  }
}

wrapped.render = function (h) {
  syncPageRows(this);
  var self = this;
  var hh = function (tag, data, children) {
    var hasClick = !!(data && data.on && data.on.click);
    var st = (data && data.staticStyle) || null;

    // 快捷键栏两行容器：展开时加高以铺满底部空白（宽屏 32px / tall 28px）。
    if (tag === 'div' && st && st.flexDirection === 'row' && st.height === '26px' &&
        st.backgroundColor === '#0d1117' && !hasClick) {
      st.height = self.isTall && self.isTall() ? '28px' : '32px';
      return h(tag, data, children);
    }

    if (tag === 'text' && st) {
      // 顶栏普通文字按钮：补背景与内边距，扩大命中区、固定间距。
      if (st.fontSize === '14px' && st.marginRight === '10px' && !st.backgroundColor && hasClick) {
        st.backgroundColor = '#21262d';
        st.paddingLeft = '6px';
        st.paddingRight = '6px';
        st.paddingTop = '4px';
        st.paddingBottom = '4px';
        st.borderRadius = '6px';
        st.marginRight = '5px';
        return h(tag, data, children);
      }

      // 顶栏「旋N / 键」按钮：增加上下内边距，与其它顶栏按钮等高。
      if (st.fontSize === '14px' && st.paddingTop === '2px' &&
          st.marginRight === undefined && st.backgroundColor && hasClick) {
        st.paddingTop = '4px';
        st.paddingBottom = '4px';
        return h(tag, data, children);
      }

      // 顶栏状态文本：固定宽度（按旋转标签位数微调），防止状态文字推动按钮。
      if (st.flex === 1 && st.fontSize === '13px' && !hasClick) {
        var digits = String(self.rot === undefined ? 0 : self.rot).length;
        var statusW = 518 - 8 * digits;
        return wrapClippedText(h, data, children, statusW, 24, { marginRight: '4px' });
      }

      // 面板标题：按面板类型固定宽度，让右侧按钮稳定靠右。
      if (st.flex === 1 && st.fontSize === '15px' && !hasClick) {
        var titleW = self.panel === 'fav' ? 756 : 838;
        return wrapClippedText(h, data, children, titleW, 24, {});
      }

      // 输入栏：固定宽度，长输入不再把 ★/历史/常用/键盘/发送 挤走。
      if (st.flex === 1 && st.fontSize === '15px' && hasClick) {
        delete st.flex;
        st.width = '670px';
        st.height = '26px';
        st.lines = 1;
        st.textOverflow = 'ellipsis';
        st.backgroundColor = '#0d1117';
        st.paddingLeft = '8px';
        st.paddingRight = '8px';
        st.borderRadius = '6px';
        return h(tag, data, children);
      }

      // 历史/常用列表命令行：固定宽度，▶ 对齐且整段可点。
      if (st.flex === 1 && st.fontSize === '14px' && hasClick &&
          !st.height && !st.backgroundColor) {
        delete st.flex;
        st.width = self.panel === 'fav' ? '840px' : '878px';
        st.height = '20px';
        st.lines = 1;
        st.textOverflow = 'ellipsis';
        return h(tag, data, children);
      }

      // SSH 表单字段：加宽至面板可用宽度，整块背景区域可点。
      if (st.flex === 1 && st.fontSize === '14px' && hasClick && st.height === '28px') {
        delete st.flex;
        st.width = '582px';
        st.lines = 1;
        st.textOverflow = 'ellipsis';
        return h(tag, data, children);
      }

      // SSH 面板「连接 / 取消」：原来是无背景裸文字，补背景与内边距。
      if (st.fontSize === '15px' && hasClick && !st.backgroundColor &&
          !st.paddingLeft && !st.width) {
        st.backgroundColor = '#21262d';
        st.paddingLeft = '10px';
        st.paddingRight = '10px';
        st.paddingTop = '3px';
        st.paddingBottom = '3px';
        st.borderRadius = '5px';
        return h(tag, data, children);
      }

      // 快捷键条按钮：轻微增大上下命中区（2px，保持两行之间有间距）。
      if (st.fontSize === '13px' && hasClick && st.backgroundColor === '#21262d') {
        st.paddingTop = '2px';
        st.paddingBottom = '2px';
        if (st.borderRadius === undefined) st.borderRadius = '5px';
        return h(tag, data, children);
      }

      // 常用列表删除按钮 x：从裸小字改为可见的小按钮，靠右对齐。
      if (st.fontSize === '13px' && hasClick && st.position === 'absolute' &&
          st.color === '#f85149') {
        st.backgroundColor = '#21262d';
        st.borderRadius = '5px';
        st.paddingTop = '1px';
        st.paddingBottom = '1px';
        st.top = '1px';
        st.right = '8px';
        return h(tag, data, children);
      }
    }
    return h(tag, data, children);
  };
  return orig.render.call(this, hh);
};

export default wrapped;
