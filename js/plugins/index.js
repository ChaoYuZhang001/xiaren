// 插件列表：每个文件 export default (api) => ({ 钩子 })
import commands from './commands.js';
import touch from './touch.js';
import juice from './juice.js';
import tutorial from './tutorial.js';
import netcfg from './netcfg.js';
import look from './look.js';
import perf from './perf.js';
import bosses from './bosses.js';

export const PLUGINS = [perf, look, juice, commands, touch, tutorial, netcfg, bosses];
