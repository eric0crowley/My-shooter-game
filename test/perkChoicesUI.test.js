import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPerkChoices } from '../src/ui/PerkChoices.js';
class Element extends EventTarget {
 constructor(tag){super();this.tagName=tag.toUpperCase();this.children=[];this.attrs={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attrs[k]=v;}
}
const doc={createElement:tag=>new Element(tag)};
const choices=[{id:'hands',icon:'↻',name:'Hands',text:'Reload faster',max:3},{id:'legs',icon:'»',name:'Legs',text:'Move faster',max:2}];
function setup(){const root=new Element('div'),selected=[];renderPerkChoices(root,choices,{doc,owned:{hands:1},format:String,onChoose:i=>selected.push(i)});return {root,selected};}
function fire(el,type,props={}){const e=new Event(type,{cancelable:true});for(const [k,v]of Object.entries(props))Object.defineProperty(e,k,{value:v});el.dispatchEvent(e);return e;}
test('perk renderer uses semantic buttons, stable IDs and current next-level text',()=>{
 const {root}=setup();assert.equal(root.children.length,2);const b=root.children[0];assert.equal(b.type,'button');assert.equal(b.id,'perk-choice-0');assert.equal(b.children[3].textContent,'سطح 2 از 3');assert.match(b.attrs['aria-label'],/Hands.*Reload faster/);
});
test('pointer selection prevents gameplay propagation/default and cannot pay twice',()=>{
 const {root,selected}=setup();const e=fire(root.children[0],'pointerdown',{button:0});assert.equal(e.defaultPrevented,true);
 fire(root.children[0],'click',{detail:1});fire(root.children[1],'pointerdown',{button:0});assert.deepEqual(selected,[0]);
});
test('keyboard/screen-reader semantic click selects a perk',()=>{
 const {root,selected}=setup();fire(root.children[1],'click',{detail:0});assert.deepEqual(selected,[1]);
});
test('secondary mouse and ordinary click do not bypass pointer selection',()=>{
 const {root,selected}=setup();fire(root.children[0],'pointerdown',{button:2});fire(root.children[0],'click',{detail:1});assert.deepEqual(selected,[]);
});
test('new offering resets selection latch; empty offering clears old buttons',()=>{
 const {root,selected}=setup();fire(root.children[0],'click',{detail:0});
 renderPerkChoices(root,choices,{doc,onChoose:i=>selected.push(i)});fire(root.children[1],'click',{detail:0});assert.deepEqual(selected,[0,1]);
 renderPerkChoices(root,[],{doc});assert.equal(root.children.length,0);
});
