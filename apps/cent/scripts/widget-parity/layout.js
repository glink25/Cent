/**
 * @widget-api 2.0
 * @name Layout boundaries
 */
export default function Main(ctx) {
    const [selected, setSelected] = ctx.state("selected", "a");
    const [flip, setFlip] = ctx.state("flip", false);
    const [name, setName] = ctx.state("name", "");
    const tiles = flip ? ["b", "a"] : ["a", "b"];
    return Column(
        Row(
            Container(Text("固定宽度")).key("fixed").style({ width: 80, minWidth: 80, shrink: 0, paddingX: 4 }),
            Container(Text("长文本 Long text")).key("flexible").style({ grow: 1, shrink: 1, minWidth: 64, maxWidth: 180 }),
            Container(Text("50%")).key("relative").style({ width: "50%", height: 24 }),
        ).key("sizes").style({ wrap: true, gap: 8, align: "center", justify: "space-between" }),
        Row(
            Image("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yP1sAAAAASUVORK5CYII=")
                .key("image").style({ width: 16, height: 16, mode: "contain" }),
            Line({ points: [[5, 20], [25, 5], [45, 20]], viewBox: "5 5 40 15", color: "#2563eb", label: "Trend" })
                .key("line").style({ width: 80, height: 24 }),
        ).gap(6),
        ChoiceGroup({ label: "Tiles", value: selected, onChange: setSelected }, ...tiles.map(key =>
            Choice({ value: key, label: key, disabled: key === "b", selectedStyle: { borderColor: "theme:accent" } },
                Text(key)).key(key).style({ borderWidth: 1, borderColor: "theme:border" }))
        ).key("tiles"),
        Input({ label: "Name", value: name, onChange: setName }).key("name"),
        Text(name).key("echo").style({ fontWeight: "semibold", textAlign: "center", color: "theme:accent" }),
        Button("Reverse").key("reverse").onTap(() => setFlip(previous => !previous)),
    ).key("layout").gap(8).style({ width: "100%", paddingX: 8, paddingY: 4, background: "theme:surface" });
}
