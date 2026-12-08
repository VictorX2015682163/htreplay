import {containerIcon} from './container-catalog.js?v=loot3';

const supplies = {
  valuables: ['怀表','银币','金手镯','纪念章','机械表'],
  electronics: ['固态硬盘','内存条','处理器','电源模块','电路板'],
  tools: ['螺丝刀','钳子','绝缘胶带','轴承','扳手'],
  medical: ['绷带','止血带','急救包','消毒用品'],
  personal: ['移动电源','手表','零钱包','打火机','钥匙扣'],
  equipment: ['护目镜','战术手电','弹匣袋','耳机'],
  general: ['胶带','电池','手电筒','收音机','工作手套']
};
const itemArt = {
  怀表:'◴',银币:'◎',金手镯:'◯',纪念章:'✵',机械表:'◴',
  固态硬盘:'▤',内存条:'▥',处理器:'▦',电源模块:'▣',电路板:'▦',
  螺丝刀:'╱',钳子:'✂',绝缘胶带:'◉',轴承:'◎',扳手:'⚒',
  绷带:'▧',止血带:'◉',急救包:'✚',消毒用品:'✚',
  移动电源:'▣',手表:'◴',零钱包:'▰',打火机:'▤',钥匙扣:'⚿',
  护目镜:'◉',战术手电:'☼',弹匣袋:'▥',耳机:'♬',
  胶带:'◉',电池:'▣',手电筒:'☼',收音机:'▤',工作手套:'▧'
};
function category(type) {
  if (/保险/.test(type)) return 'valuables';
  if (/电脑|服务器/.test(type)) return 'electronics';
  if (/工具/.test(type)) return 'tools';
  if (/医/.test(type)) return 'medical';
  if (/旅行|手提|衣服|背包|登山/.test(type)) return 'personal';
  if (/武器|弹药|返回舱/.test(type)) return 'equipment';
  return 'general';
}
function contents(type) {
  const kind=category(type);
  const pool=supplies[kind].slice();
  const count=1+Math.floor(Math.random()*Math.min(pool.length,4));
  return Array.from({length:count},()=>({name:pool.splice(Math.floor(Math.random()*pool.length),1)[0],kind}));
}
function itemTile(node,item,count) {
  const art=document.createElement('span');
  art.className='loot-item-art';
  art.setAttribute('aria-hidden','true');
  art.textContent=itemArt[item.name];
  const label=document.createElement('span');
  label.className='loot-item-name';
  label.textContent=item.name+(count>1?' × '+count:'');
  node.dataset.kind=item.kind;
  node.append(art,label);
}

export function createContainerSearch(onClose) {
  const panel=document.getElementById('containerPanel');
  const title=document.getElementById('containerTitle');
  const icon=document.getElementById('containerIcon');
  const status=document.getElementById('containerStatus');
  const slots=document.getElementById('containerSlots');
  const inventory=document.getElementById('searchBackpack');
  const begin=document.getElementById('beginContainerSearch');
  const takeAll=document.getElementById('takeContainer');
  const close=document.getElementById('closeContainer');
  const records=new Map(), backpack=new Map();
  const slotCount=12;
  let record=null, timer=null;

  function take(index) {
    const item=record.items[index];
    if(!item||index>=record.revealed)return;
    const count=(backpack.get(item.name)?.count||0)+1;
    backpack.set(item.name,{...item,count});
    record.items[index]=null;
  }
  function render() {
    const {items,revealed,started}=record;
    const complete=revealed===items.length;
    const remaining=items.some(Boolean);
    status.textContent=!started?'等待搜索':!complete?'搜索中 · '+revealed+' / '+items.length:
      remaining?'搜索完成':'容器已空';
    begin.hidden=started;
    takeAll.disabled=!items.slice(0,revealed).some(Boolean);

    const focusedSlot=document.activeElement?.dataset.lootIndex;
    slots.replaceChildren();
    for(let index=0;index<slotCount;index++){
      const item=items[index];
      const hidden=item&&index>=revealed;
      const node=document.createElement(item&&!hidden?'button':'div');
      node.className='loot-slot';
      if(hidden){
        node.textContent='?';
        node.classList.add('loot-unknown');
        if(started&&index===revealed)node.classList.add('loot-scanning');
      }else if(item){
        node.type='button';
        node.dataset.lootIndex=index;
        node.setAttribute('aria-label','拾取'+item.name);
        itemTile(node,item);
        node.onclick=()=>{take(index);render();};
      }
      slots.append(node);
      if(node.dataset.lootIndex!==undefined&&node.dataset.lootIndex===focusedSlot)node.focus();
    }
    if(focusedSlot!==undefined&&!slots.contains(document.activeElement))close.focus();

    inventory.replaceChildren();
    for(const item of backpack.values()){
      const node=document.createElement('li');
      node.className='loot-slot';
      itemTile(node,item,item.count);
      inventory.append(node);
    }
    if(!backpack.size){
      const empty=document.createElement('li');
      empty.className='loot-empty';
      empty.textContent='背包为空';
      inventory.append(empty);
    }
  }
  function reveal() {
    if(!record||record.revealed>=record.items.length)return;
    timer=setTimeout(()=>{record.revealed++;render();reveal();},650);
  }
  function startSearch() {
    if(!record||record.started)return;
    record.started=true;
    render();
    close.focus();
    reveal();
  }
  function dismiss(resume=true) {
    if(!record)return;
    record=null;
    clearTimeout(timer);
    panel.close();
    onClose(resume);
  }
  begin.onclick=startSearch;
  close.onclick=()=>dismiss();
  panel.oncancel=event=>{event.preventDefault();dismiss();};
  panel.addEventListener('keydown',event=>{
    if((event.code==='KeyF'||event.key==='Escape')&&!event.repeat){
      event.preventDefault();
      if(event.code==='KeyF'&&!record.started)startSearch();
      else dismiss();
    }
    event.stopPropagation();
  });
  takeAll.onclick=()=>{
    for(let i=0;i<record.revealed;i++)take(i);
    render();
    close.focus();
  };
  return {
    get open(){return record!==null;},
    dismiss,
    show(target) {
      if(!records.has(target.id))records.set(target.id,{items:contents(target.type),revealed:0,started:false});
      record=records.get(target.id);
      title.textContent=target.type;
      icon.src=containerIcon(target.type);
      render();
      panel.showModal();
      if(record.started){close.focus();reveal();}
      else begin.focus();
    }
  };
}
