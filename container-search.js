// Local practice inventory. Generate each container once per session.
const supplies = {
  valuables: ['怀表','银币','金手镯','纪念章','机械表'],
  electronics: ['固态硬盘','内存条','处理器','电源模块','电路板'],
  tools: ['螺丝刀','钳子','绝缘胶带','轴承','扳手'],
  medical: ['绷带','止血带','急救包','消毒用品'],
  personal: ['移动电源','手表','零钱包','打火机','钥匙扣'],
  equipment: ['护目镜','战术手电','弹匣袋','耳机'],
  general: ['胶带','电池','手电筒','收音机','工作手套']
};
function contents(type) {
  let group = 'general';
  if (/保险/.test(type)) group = 'valuables';
  else if (/电脑|服务器/.test(type)) group = 'electronics';
  else if (/工具/.test(type)) group = 'tools';
  else if (/医/.test(type)) group = 'medical';
  else if (/旅行|手提|衣服|背包|登山/.test(type)) group = 'personal';
  else if (/武器|弹药/.test(type)) group = 'equipment';
  const pool = supplies[group].slice();
  const count = 1 + Math.floor(Math.random()*Math.min(pool.length,4));
  return Array.from({length:count},() => pool.splice(Math.floor(Math.random()*pool.length),1)[0]);
}

export function createContainerSearch(onClose) {
  const panel = document.getElementById('containerPanel');
  const title = document.getElementById('containerTitle');
  const status = document.getElementById('containerStatus');
  const slots = document.getElementById('containerSlots');
  const inventory = document.getElementById('searchBackpack');
  const takeAll = document.getElementById('takeContainer');
  const close = document.getElementById('closeContainer');
  const records = new Map(), backpack = new Map();
  let record = null, timer = null;

  function take(index) {
    const name = record.items[index];
    if (!name || index >= record.revealed) return;
    backpack.set(name,(backpack.get(name) || 0)+1);
    record.items[index] = null;
  }
  function render() {
    if (!record) return;
    const searching = record.revealed < record.items.length;
    const remaining = record.items.filter(Boolean).length;
    status.textContent = searching ? '搜索中 · '+record.revealed+' / '+record.items.length :
      remaining ? '搜索完成 · 点击物品拾取' : '容器已空';
    const focusedSlot = document.activeElement?.dataset.lootIndex;
    slots.replaceChildren();
    record.items.forEach((name,index) => {
      if (!name) return;
      const button = document.createElement('button');
      const unknown = index >= record.revealed;
      button.disabled = unknown;
      button.className = 'loot-slot';
      button.dataset.lootIndex = index;
      button.textContent = unknown ? '待搜索' : name;
      if (!unknown) button.setAttribute('aria-label','拾取'+name);
      button.onclick = () => { take(index); render(); };
      slots.append(button);
      if (button.dataset.lootIndex === focusedSlot) button.focus();
    });
    if (focusedSlot !== undefined && !slots.contains(document.activeElement)) close.focus();
    takeAll.disabled = !record.items.slice(0,record.revealed).some(Boolean);
    inventory.replaceChildren();
    for (const [name,count] of backpack) {
      const item=document.createElement('li');
      item.textContent=name+' × '+count;
      inventory.append(item);
    }
    if (!backpack.size) {
      const empty=document.createElement('li');
      empty.textContent='背包为空';
      inventory.append(empty);
    }
  }
  function reveal() {
    if (!record || record.revealed >= record.items.length) return;
    timer=setTimeout(() => { record.revealed++; render(); reveal(); },650);
  }
  function dismiss(resume=true) {
    if (!record) return;
    record=null;
    clearTimeout(timer);
    panel.close();
    onClose(resume);
  }
  close.onclick=() => dismiss();
  panel.oncancel=event => {event.preventDefault();dismiss();};
  panel.addEventListener('keydown',event => {
    if ((event.code==='KeyF' || event.key==='Escape') && !event.repeat) {
      event.preventDefault();
      dismiss();
    }
    event.stopPropagation();
  });
  takeAll.onclick=() => {
    for(let i=0;i<record.revealed;i++) take(i);
    render();
    close.focus();
  };
  return {
    get open(){return record !== null;},
    dismiss,
    show(target) {
      if (!records.has(target.id)) records.set(target.id,{items:contents(target.type),revealed:0});
      record=records.get(target.id);
      title.textContent=target.type;
      render();
      panel.showModal();
      close.focus();
      reveal();
    }
  };
}
