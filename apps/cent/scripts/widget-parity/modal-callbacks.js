/**
 * @widget-api 2.1
 * @name Modal callbacks
 * @permissions storage
 */
export default function Main(ctx) {
    const [count, setCount] = ctx.state("count", 0);
    return Column(
        Text(String(count)),
        Button("Bare call").key("bare").onTap(() => {
            ctx.openModal(Editor, { source: "bare" }, { title: "Editor" });
            setCount(value => value + 1);
        }),
        Button("Return promise").key("return").onTap(() =>
            ctx.openModal(Editor, { source: "return" }, { title: "Editor" })),
        Button("Await promise").key("await").onTap(async () => {
            await ctx.openModal(Editor, { source: "await" }, { title: "Editor" });
        }),
    );
}

export function Editor(ctx) {
    const form = ctx.form("draft", { note: "", confirmed: false });
    const [error, setError] = ctx.state("error", "");
    return Column(
        Text(ctx.params.source ?? ""),
        Input({ label: "Note", ...form.field("note") }).key("note"),
        Switch({ label: "Confirm", ...form.field("confirmed") }).key("confirmed"),
        Text(error),
        Button("Next").key("next").onTap(() => ctx.openModal(Editor, { source: "nested" })),
        Button("Save").key("save").onTap(async () => {
            try {
                await ctx.api.setStorage(form.values);
                await ctx.closeModal();
            } catch (error) {
                setError(error.message);
            }
        }),
        Button("Cancel").key("cancel").onTap(() => ctx.closeModal()),
    );
}
