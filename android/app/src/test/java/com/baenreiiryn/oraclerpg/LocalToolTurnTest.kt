package com.baenreiiryn.oraclerpg

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class LocalToolTurnTest {
    private data class Response(val text: String, val tools: List<String> = emptyList())

    @Test fun ordinaryNarrationAndImagesKeepTextOnlyReplies() {
        val response = Response("A ponte está fechada.")
        assertEquals(response, completeLocalToolTurn("", { retry ->
            check(!retry)
            response
        }, Response::tools))
    }

    @Test fun openingAcceptsOneSceneCallWithoutRetrying() {
        val response = Response("", listOf("scene_set"))
        assertEquals(response, completeLocalToolTurn("scene_set", { retry ->
            check(!retry)
            response
        }, Response::tools))
    }

    @Test fun rollRepairDiscardsTextAndAttemptsOnlyOnceMore() {
        val response = Response("", listOf("request_player_roll"))
        val attempts = mutableListOf<Boolean>()
        assertEquals(response, completeLocalToolTurn("request_player_roll", { retry ->
            attempts += retry
            if (retry) response else Response("Role os dados.")
        }, Response::tools))
        assertEquals(listOf(false, true), attempts)
    }

    @Test fun wrongOrDuplicateToolCallsAreNotReturnedToTheEngine() {
        val attempts = mutableListOf<Boolean>()
        assertThrows(IllegalStateException::class.java) {
            completeLocalToolTurn("scene_set", { retry ->
                attempts += retry
                if (retry) Response("", listOf("scene_set", "scene_set"))
                else Response("", listOf("request_player_roll"))
            }, Response::tools)
        }
        assertEquals(listOf(false, true), attempts)
    }
}
