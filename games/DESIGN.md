---
name: 浣熊推币机
description: 以像素浣熊、霓虹招牌和双层推币台构成的网页街机。
colors:
  gold: "#ffd15b"
  aqua: "#68ebd6"
  pink: "#ef6fc3"
  bg: "#0b0914"
  rim: "#41334f"
  text: "#f5efff"
  muted: "#b3a7c4"
typography:
  body:
    fontFamily: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
    fontSize: "16px"
    lineHeight: 1.5
  number:
    fontFamily: '"IBM Plex Mono", "SFMono-Regular", Consolas, monospace'
rounded:
  button: "6px"
  panel: "10px"
  panel-mobile: "7px"
components:
  button-primary:
    rounded: "{rounded.button}"
    textColor: "#322010"
  button-nav:
    rounded: "{rounded.button}"
    backgroundColor: "#1c1626"
    textColor: "#d6cce3"
  panel:
    rounded: "{rounded.panel}"
    padding: "18px 20px"
---

# 浣熊推币机

## Overview

夜色中的像素街机。浣熊抱着一枚金币，身旁是金色的 COIN BANDIT 灯牌。灯牌下方的两层推台、两侧灯带和底部出币口连成一台完整的机器。远处的楼影与星点压在暗紫背景里，让玩家能看清台前每枚金币的移动。

## Colors

金色用于币面、余额和投币按钮。青绿色标示运行状态、投币口位置与本局得分。标题旁的斜杠和图鉴图标用粉色，位置滑杆用淡紫色。面板采用紫黑底色与细紫边，正文接近白色，说明文字用灰紫色。

## Typography

中文标题、按钮和说明沿用系统黑体。余额与得分使用等宽数字，左右对齐时数值变化也能读清。英文招牌、品牌副标和出币口保留像素字形。

## Layout

桌面端左侧展示机台，右侧依次排列玩家数据、宝物图鉴与投币控制。两栏等高，底部并列显示键盘提示和存档状态。

视口宽度小于 740px 时，完整机台排在最上方。数据与图鉴并排放在机台下方，下一行左侧调位置，右侧投币。页脚改为触屏提示。

## Elevation & Depth

机柜边沿有亮边、接缝、螺钉和底部阴影。币台用透视线与前后两层边缘交代落差。投币键下沿的深金色阴影在按下时收窄，同时键面下移 2px。

## Components

- **投币控制**　滑杆上方显示位置百分比，两端的箭头支持微调。金色按钮下方显示本次消耗。键盘焦点使用青绿色外框。
- **宝物图鉴**　翡翠、红宝石与紫水晶各占一个暗底格。收集后格子换上青绿色边框，右下角出现勾号。
- **玩法说明**　深紫色弹窗列出瞄准、投币和收集奖励三步，底部的金色按钮返回机台。
