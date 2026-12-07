/**
 * @widget-api 2.0
 * @name Animated WebP
 */
export default function Main() {
    return Column(Text("Animated WebP"), Image("data:image/webp;base64,UklGRoQAAABXRUJQVlA4WAoAAAACAAAADwAADwAAQU5JTQYAAAD/////AABBTk1GKAAAAAAAAAAAAA8AAA8AAPoAAABWUDhMDwAAAC8PwAMABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAAA8AAA8AAPoAAABWUDhMDwAAAC8PwAMABxDR//4HIqL/AQA=").key("two-frames").style({ width: 40, height: 40, mode: "contain" })).gap(0);
}
