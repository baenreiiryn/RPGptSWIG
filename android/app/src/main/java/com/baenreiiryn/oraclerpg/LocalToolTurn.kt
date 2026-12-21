package com.baenreiiryn.oraclerpg

/** Do not release a mandatory turn to the game engine unless it produced exactly the requested call. */
internal fun <T> completeLocalToolTurn(
    requiredTool: String,
    generate: (retry: Boolean) -> T,
    emittedTools: (T) -> List<String>,
): T {
    val first = generate(false)
    if (requiredTool.isEmpty() || emittedTools(first) == listOf(requiredTool)) return first

    // Do not replay rejected model output; the caller starts a fresh conversation on the same input.
    val second = generate(true)
    check(emittedTools(second) == listOf(requiredTool)) {
        "O modelo local não registrou a ação obrigatória ($requiredTool). Tente retomar; nenhuma ação foi aplicada."
    }
    return second
}
