package com.baenreiiryn.oraclerpg

import android.app.ActivityManager
import android.content.Context
import android.util.Base64
import com.google.ai.edge.litertlm.*
import com.google.gson.Gson
import com.google.gson.JsonParser
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock

/** Local-only inference. Model identifiers and download URLs are fixed, never supplied by a prompt. */
class LocalModelClient(private val context: Context) {
    private data class Model(val slug: String, val name: String, val repo: String, val revision: String,
                             val file: String, val bytes: Long, val sha256: String, val ramGb: Int) {
        val url get() = "https://huggingface.co/litert-community/$repo/resolve/$revision/$file"
    }
    private val catalog = listOf(
        Model("local:gemma-4-e2b-it", "Gemma 4 E2B-IT", "gemma-4-E2B-it-litert-lm",
            "6e5c4f1e395deb959c494953478fa5cec4b8008f", "gemma-4-E2B-it.litertlm",
            2588147712L, "181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c", 8),
        Model("local:gemma-4-e4b-it", "Gemma 4 E4B-IT", "gemma-4-E4B-it-litert-lm",
            "28299f30ee4d43294517a4ac93abd6163412f07f", "gemma-4-E4B-it.litertlm",
            3659530240L, "0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0", 12)
    )
    private val directory = File(context.noBackupFilesDir, "local-models").apply { mkdirs() }
    private val http = OkHttpClient.Builder().connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS).build()
    private val executor = Executors.newSingleThreadExecutor()
    private val gson = Gson()
    private val inferenceLock = ReentrantLock()
    @Volatile private var downloading = ""
    @Volatile private var downloadedBytes = 0L
    @Volatile private var downloadError = ""
    @Volatile private var inferenceError = ""
    @Volatile private var busy = false
    @Volatile private var loaded = ""
    @Volatile private var activeBackend = ""
    @Volatile private var downloadCall: okhttp3.Call? = null
    private var engine: Engine? = null
    private var engineKey = ""
    private var pendingConversation: Conversation? = null
    private var conversationKey = ""
    private var expectedInput = ""
    private val lastCallNames = mutableMapOf<String, String>()

    private fun lookup(slug: String) = catalog.firstOrNull { it.slug == slug }
        ?: throw IllegalArgumentException("Modelo local não reconhecido.")
    private fun file(model: Model) = File(directory, model.file)
    private fun installed(model: Model) = file(model).isFile && file(model).length() == model.bytes

    fun status(): JSONObject {
        val memory = ActivityManager.MemoryInfo()
        (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(memory)
        val models = JSONArray()
        for (model in catalog) models.put(JSONObject().put("slug", model.slug).put("displayName", model.name)
            .put("bytes", model.bytes).put("recommendedRamGb", model.ramGb).put("installed", installed(model)))
        return JSONObject().put("supported", android.os.Build.SUPPORTED_ABIS.contains("arm64-v8a"))
            .put("models", models).put("downloading", downloading).put("downloadedBytes", downloadedBytes)
            .put("downloadError", downloadError).put("inferenceError", inferenceError)
            .put("busy", busy).put("loaded", loaded).put("backend", activeBackend)
            .put("ramBytes", memory.totalMem).put("freeBytes", directory.usableSpace)
    }

    @Synchronized fun download(slug: String) {
        val model = lookup(slug)
        if (installed(model)) return
        check(android.os.Build.SUPPORTED_ABIS.contains("arm64-v8a")) { "Este modelo requer Android ARM64." }
        check(downloading.isEmpty()) { "Já existe um download em andamento." }
        check(directory.usableSpace > model.bytes + 256L * 1024 * 1024) { "Espaço insuficiente para o modelo." }
        downloading = slug
        downloadedBytes = 0L
        downloadError = ""
        executor.execute {
            val temporary = File(directory, model.file + ".part")
            try {
                val digest = MessageDigest.getInstance("SHA-256")
                val call = http.newCall(Request.Builder().url(model.url).build())
                downloadCall = call
                call.execute().use { response ->
                    check(response.isSuccessful) { "Download falhou (HTTP ${response.code})." }
                    val body = response.body ?: error("Download vazio.")
                    body.byteStream().use { input ->
                        temporary.outputStream().buffered().use { output ->
                            val buffer = ByteArray(256 * 1024)
                            while (true) {
                                val count = input.read(buffer)
                                if (count < 0) break
                                downloadedBytes += count
                                check(downloadedBytes <= model.bytes) { "Tamanho inesperado do arquivo." }
                                digest.update(buffer, 0, count)
                                output.write(buffer, 0, count)
                            }
                        }
                    }
                }
                val checksum = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
                check(temporary.length() == model.bytes && checksum == model.sha256) { "Arquivo incompleto ou checksum inválido." }
                check(temporary.renameTo(file(model))) { "Não foi possível instalar o modelo." }
            } catch (error: Exception) {
                downloadError = error.message ?: "Download interrompido."
                temporary.delete()
            } finally {
                downloadCall = null
                downloading = ""
                downloadedBytes = 0L
            }
        }
    }

    fun cancelDownload() { downloadCall?.cancel() }

    fun remove(slug: String) {
        val model = lookup(slug)
        check(downloading != slug) { "Cancele o download primeiro." }
        check(inferenceLock.tryLock()) { "A IA está trabalhando. Aguarde." }
        try {
            if (loaded == slug) releaseEngine()
            if (file(model).exists()) check(file(model).delete()) { "Não foi possível remover o modelo." }
        } finally { inferenceLock.unlock() }
    }

    private fun closeConversation() {
        try { pendingConversation?.close() } catch (_: Exception) {}
        pendingConversation = null
        conversationKey = ""
        expectedInput = ""
        lastCallNames.clear()
    }

    private fun releaseEngine() {
        closeConversation()
        try { engine?.close() } catch (_: Exception) {}
        engine = null
        engineKey = ""
        loaded = ""
        activeBackend = ""
    }

    fun unload() {
        check(inferenceLock.tryLock()) { "A IA está trabalhando. Aguarde." }
        try { releaseEngine() } finally { inferenceLock.unlock() }
    }

    private fun getEngine(model: Model, backend: String, contextTokens: Int, vision: Boolean): Engine {
        val key = "${model.slug}:$backend:$contextTokens:$vision"
        if (engineKey == key && engine != null) return engine!!
        releaseEngine()
        val backends = if (backend == "cpu") listOf("cpu") else listOf("gpu", "cpu")
        var last: Throwable? = null
        for (choice in backends) {
            val hardware = if (choice == "gpu") Backend.GPU() else Backend.CPU(threadCount = 4)
            val candidate = Engine(EngineConfig(
                modelPath = file(model).absolutePath, backend = hardware,
                visionBackend = if (vision) hardware else null, maxNumTokens = contextTokens,
                maxNumImages = if (vision) 1 else null, cacheDir = context.cacheDir.absolutePath))
            try {
                candidate.initialize()
                engine = candidate
                engineKey = key
                loaded = model.slug
                activeBackend = choice
                return candidate
            } catch (error: Throwable) {
                last = error
                try { candidate.close() } catch (_: Throwable) {}
                if (error is OutOfMemoryError) break
            }
        }
        throw IllegalStateException("Não foi possível carregar o modelo local: ${last?.message ?: "runtime indisponível"}")
    }

    private fun objects(array: JSONArray): List<JSONObject> =
        (0 until array.length()).mapNotNull { array.optJSONObject(it) }

    private fun contents(item: JSONObject): List<Content> {
        val value = item.opt("content")
        if (value is String) return listOf(Content.Text(value))
        if (value !is JSONArray) return emptyList()
        return objects(value).mapNotNull { part ->
            when (part.optString("type")) {
                "input_text", "output_text", "text" -> Content.Text(part.optString("text"))
                "input_image" -> {
                    val url = part.optString("image_url")
                    require(url.startsWith("data:image/") && url.contains(";base64,")) { "Use uma imagem local incorporada." }
                    Content.ImageBytes(Base64.decode(url.substringAfter(";base64,"), Base64.DEFAULT))
                }
                else -> null
            }
        }
    }

    private fun args(text: String): Map<String, Any?> {
        val parsed = JsonParser.parseString(text)
        require(parsed.isJsonObject) { "Argumentos inválidos." }
        @Suppress("UNCHECKED_CAST")
        return gson.fromJson(parsed, Map::class.java) as Map<String, Any?>
    }

    // Convert the Responses transcript into actual Gemma roles, preserving tool calls/results.
    private fun transcript(items: List<JSONObject>): List<Message> {
        val result = mutableListOf<Message>()
        val names = mutableMapOf<String, String>()
        var users = mutableListOf<Content>()
        var modelParts = mutableListOf<Content>()
        var calls = mutableListOf<ToolCall>()
        var results = mutableListOf<Content>()
        fun flushUsers() { if (users.isNotEmpty()) { result.add(Message.user(Contents.of(users))); users = mutableListOf() } }
        fun flushModel() { if (modelParts.isNotEmpty() || calls.isNotEmpty()) {
            result.add(Message.model(Contents.of(modelParts), calls.toList())); modelParts = mutableListOf(); calls = mutableListOf()
        } }
        fun flushResults() { if (results.isNotEmpty()) { result.add(Message.tool(Contents.of(results))); results = mutableListOf() } }
        for (item in items) when (item.optString("type")) {
            "function_call" -> {
                flushUsers(); flushResults()
                val name = item.getString("name")
                names[item.getString("call_id")] = name
                calls.add(ToolCall(name, args(item.optString("arguments", "{}"))))
            }
            "function_call_output" -> {
                flushUsers(); flushModel()
                val name = names[item.optString("call_id")] ?: lastCallNames[item.optString("call_id")]
                    ?: throw IllegalArgumentException("Resposta de ferramenta sem chamada correspondente.")
                val data = item.optString("output")
                val parsed = try { gson.fromJson(data, Any::class.java) } catch (_: Exception) { data }
                results.add(Content.ToolResponse(name, parsed))
            }
            "reasoning" -> Unit // Never put hidden thinking back into a new conversation.
            else -> {
                val role = item.optString("role")
                if (role == "assistant") {
                    flushUsers(); flushResults(); modelParts.addAll(contents(item))
                } else if (role in listOf("user", "developer", "system")) {
                    flushModel(); flushResults(); users.addAll(contents(item))
                }
            }
        }
        flushUsers(); flushModel(); flushResults()
        return result
    }

    private fun toolProviders(tools: List<JSONObject>) = tools.map { spec ->
        require(spec.optString("type") == "function") { "A busca web não está disponível na IA local." }
        val schema = JSONObject().put("name", spec.getString("name"))
            .put("description", spec.optString("description")).put("parameters", spec.getJSONObject("parameters"))
        tool(object : OpenApiTool {
            override fun getToolDescriptionJsonString() = schema.toString()
            override fun execute(paramsJsonString: String): String =
                error("Ferramentas devem ser executadas e validadas pelo motor do OracleRPG.")
        })
    }

    /** No network requests are made here, and no function is executed inside the model runtime. */
    @OptIn(ExperimentalApi::class)
    fun respond(payload: JSONObject): JSONObject {
        val model = lookup(payload.getString("model"))
        check(installed(model)) { "Baixe o modelo local antes de jogar." }
        check(inferenceLock.tryLock()) { "A IA local já está gerando. Aguarde a resposta." }
        busy = true
        inferenceError = ""
        try {
            val items = objects(payload.getJSONArray("input"))
            val toolList = objects(payload.optJSONArray("tools") ?: JSONArray())
            val forced = payload.optJSONObject("toolChoice")?.optString("name").orEmpty()
            val selectedTools = if (forced.isNotEmpty()) toolList.filter { it.optString("name") == forced } else toolList
            if (forced.isNotEmpty()) require(selectedTools.isNotEmpty()) { "Ferramenta obrigatória indisponível." }
            val providers = toolProviders(selectedTools)
            val hasImage = items.any { item -> (item.opt("content") as? JSONArray)?.let { objects(it).any { part -> part.optString("type") == "input_image" } } == true }
            val tokens = payload.optInt("localContext", 8192).coerceIn(4096, 16384)
            val backend = payload.optString("localBackend", "auto").let { if (it == "cpu") "cpu" else "auto" }
            val runtime = getEngine(model, backend, tokens, hasImage)
            val instructions = payload.optString("instructions") +
                if (forced.isNotEmpty()) "\nChame obrigatoriamente a função $forced, sem substituir a chamada por texto." else ""
            val key = "$engineKey\n$instructions\n${JSONArray(selectedTools)}"
            val prefixSize = if (expectedInput.isEmpty()) 0 else JSONArray(expectedInput).length()
            val prefix = JSONArray(items.take(prefixSize)).toString()
            val tail = items.drop(prefixSize)
            val canReuse = pendingConversation != null && conversationKey == key &&
                prefix == expectedInput && tail.isNotEmpty() && tail.all { it.optString("type") == "function_call_output" }
            // The published Android LiteRT-LM uses FST constraints, which accept only Auto.
            // Offer a required tool alone and validate it in the app instead of forcing it in JNI.
            fun beginConversation(retry: Boolean): Pair<Conversation, Message> {
                closeConversation()
                val messages = transcript(items)
                require(messages.isNotEmpty()) { "Entrada vazia." }
                ExperimentalFlags.enableConversationConstrainedDecoding = forced.isNotEmpty()
                val system = if (retry) instructions +
                    "\nA tentativa anterior não registrou a ação obrigatória. Retorne exatamente uma chamada a $forced com os argumentos da ação atual. Não escreva narração ou descreva a chamada em texto." else instructions
                val conversation = runtime.createConversation(ConversationConfig(
                    systemInstruction = Contents.of(system),
                    initialMessages = messages.dropLast(1),
                    tools = providers, automaticToolCalling = false,
                    samplerConfig = SamplerConfig(64, 0.95, 0.8),
                    maxOutputToken = payload.optInt("localMaxOutput", 512).coerceIn(128, 2048),
                    thinkingConfig = ThinkingConfig(false)))
                pendingConversation = conversation
                conversationKey = key
                return conversation to messages.last()
            }
            val output = completeLocalToolTurn(forced, generate = { retry ->
                val (conversation, message) = if (canReuse && !retry) {
                    pendingConversation!! to transcript(tail).single()
                } else beginConversation(retry)
                if (forced.isEmpty()) conversation.sendMessage(message)
                else conversation.sendMessage(message, toolChoice = ToolChoice.Auto)
            }, emittedTools = { response -> response.toolCalls.map { it.name } })
            val narration = output.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }.trim()
            val responseItems = JSONArray()
            if (narration.isNotBlank()) responseItems.put(JSONObject().put("type", "message").put("role", "assistant")
                .put("content", JSONArray().put(JSONObject().put("type", "output_text").put("text", narration))))
            for (call in output.toolCalls) {
                require(selectedTools.any { it.optString("name") == call.name }) { "O modelo pediu uma ferramenta não disponibilizada." }
                val id = "local_" + UUID.randomUUID().toString()
                lastCallNames[id] = call.name
                responseItems.put(JSONObject().put("type", "function_call").put("call_id", id)
                    .put("name", call.name).put("arguments", gson.toJson(call.arguments)))
            }
            check(responseItems.length() > 0) { "O modelo local não retornou uma resposta." }
            if (output.toolCalls.isNotEmpty()) {
                expectedInput = JSONArray(items + objects(responseItems)).toString()
            } else closeConversation()
            if (hasImage) releaseEngine()
            return JSONObject().put("output", responseItems).put("output_text", narration)
        } catch (error: Throwable) {
            inferenceError = error.message ?: "Falha no modelo local."
            releaseEngine()
            throw IllegalStateException(inferenceError, error)
        } finally {
            busy = false
            inferenceLock.unlock()
        }
    }
}
