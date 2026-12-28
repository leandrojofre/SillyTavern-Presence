import {
    log,
    debug,
    warn,
    addPresenceTrackerToMessages,
    getCurrentParticipants,
    context,
    isActive,
    saveChatDebounced,
    t,
    getUniqueArray,
    extensionSettings,
    htmlPrefix,
    toggleVisibilityAllMessages,
} from '../../index.js';

import { commonEnumProviders } from '../../../../../slash-commands/SlashCommandCommonEnumsProvider.js';
import { isTrueBoolean, stringToRange } from '../../../../../utils.js';
import { onGroupMemberDrafted } from './eventListeners.js';

// * MARK:Methods

const {
    SlashCommandEnumValue,
    characters,
} = SillyTavern.getContext();

function sanitizeCharID(str) {
    return str.replace(/(\.[\w\d]+)$/i, '');
}

/**
 * @returns {(Character|StatUsMaximus.UserCharacter)[]}
 */
function getChatMembers() {
    const {characters, characterId, groupId, groups} = context();
    const group = groupId ? groups.find(g => g.id === groupId) : null;
    const members = group ? group.members.map(m => characters.find(c => c.avatar === m)) : [];
    const statuses = Presence
        .getStatusAvatarMap({onlyEnabled: false})
        .values()
        .map(s => s.getCharacter());

    if (!members.length && characterId) members.push(characters[characterId]);

    return [
        ...members,
        ...statuses,
    ];
}

/**
 * @param {string} search
 * @param {object} [options]
 * @param {boolean} [options.allowAvatar]
 * @return {Character|StatUsMaximus.UserCharacter}
 */
function findCharacter(search, {allowAvatar = true} = {}) {
    const {characters} = context();
    const members = getChatMembers();
    let character;

    search = String(search).trim();

    if (allowAvatar) character = members.find(m => m.avatar === search);
    if (allowAvatar && !character) character = characters.find(c => c.avatar === search);

    if (!character) character = members.find(m => m.name === search);
    if (!character) character = characters.find(c => c.name === search);

    return character;
}

/** @param {ChatMessage[]} messages */
function getDefaultIDRange(messages) {
    return {
        start: 0,
        end: messages.length - 1
    };
}

const ENUMS_PROVIDER = {
    characters: function() {
        return characters.map(char => new SlashCommandEnumValue(char.name));
    },

    status: function() {
        return Presence.getStatusAvatarMap()
            .values()
            .map(s => new SlashCommandEnumValue(s.avatar, s.name));
    },

    entities: () => [
        ...ENUMS_PROVIDER.status(),
        ...ENUMS_PROVIDER.characters()
    ],

    boolean: [
        new SlashCommandEnumValue('true'),
        new SlashCommandEnumValue('false')
    ],
};

async function commandForget(namedArgs, message_id) {
    if (!isActive()) return;

    const {chat: chat_messages} = context();
    const {name: charName} = namedArgs;
    const messageRange = stringToRange(message_id, 0, chat_messages.length - 1);
    const messageId = messageRange?.start;

    log(`/presenceForgetAll name="${charName}" ${message_id}`);

    if (charName.length == 0) return;
    if (messageRange == null) return toastr.error(`ID range provided for /presenceForget is invalid`, Presence.extensionName);

    const char = findCharacter(charName)?.avatar;

    if (!char) return toastr.error(`Character name provided for /presenceForget doesn't exist within the character list`, Presence.extensionName);

    if (messageRange.start === messageRange.end) {
        if (isNaN(messageId))
            return toastr.error(`Message ID provided for /presenceForget is not a number`, Presence.extensionName);

        if (chat_messages[messageId] === undefined)
            return toastr.error(`Message ID provided for /presenceForget doesn't exist within the chat`, Presence.extensionName);

        chat_messages[messageId].present = chat_messages[messageId].present || [];
        chat_messages[messageId].present = chat_messages[messageId].present.filter((group_member) => group_member != char);

        log(`Removed message with id=${messageId} from the memory of ${charName}`);
        saveChatDebounced();
        await addPresenceTrackerToMessages(true);
        return;
    }

    for (let messageId = messageRange.start; messageId <= messageRange.end; messageId++) {
        chat_messages[messageId].present = chat_messages[messageId].present || [];
        chat_messages[messageId].present = chat_messages[messageId].present.filter((group_member) => group_member != char);
    }

    log(`Removed all messages in the range=${messageRange.start}-${messageRange.end} from the memory of ${charName}`);

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandForgetAll(namedArgs, charName) {
    if (!isActive()) return;
    if (charName.length == 0) return;

    const {chat: chat_messages} = context();
    const char = findCharacter(charName)?.avatar;

    if (!char) return toastr.error(`Character name provided for /presenceForget doesn't exist within the character list`, Presence.extensionName);

    const charMessages = chat_messages
        .map((m, i) => ({ id: i, present: m.present || [] }))
        .filter((m) => m.present.includes(char));

    for (const charMes of charMessages) {
        chat_messages[charMes.id].present = charMes.present.filter((m) => m != char);
    }

    log(`Wiped the memory of ${charName}`);

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandRemember(namedArgs, message_id) {
    if (!isActive()) return;

    const {chat} = context();
    const {name: charName} = namedArgs;
    const messageRange = stringToRange(message_id, 0, chat.length - 1);
    const messageId = messageRange?.start;

    log(`/presenceForgetAll name="${charName}" ${message_id}`);

    if (charName.length == 0) return;
    if (messageRange == null) return toastr.error(`ID range provided for /presenceRemember is invalid`, Presence.extensionName);

    const char = findCharacter(charName)?.avatar;

    if (!char) return toastr.error(`Character name provided for /presenceRemember doesn't exist within the character list`, Presence.extensionName);

    if (messageRange.start === messageRange.end) {

        if (isNaN(messageId))
            return toastr.error(`Message ID provided for /presenceRemember is not a number`, Presence.extensionName);

        if (chat[messageId] === undefined)
            return toastr.error(`Message ID provided for /presenceRemember doesn't exist within the chat`, Presence.extensionName);

        chat[messageId].present = chat[messageId].present || [];
        chat[messageId].present.push(char);

        log(`Added message with ID=${messageId} to the memory of ${charName}`);
        saveChatDebounced();
        await addPresenceTrackerToMessages(true);
        return;
    }

    for (let messageId = messageRange.start; messageId <= messageRange.end; messageId++) {
        chat[messageId].present = chat[messageId].present || [];
        chat[messageId].present.push(char);
    }

    log(`Added all messages in the range=${messageRange.start}-${messageRange.end} to the memory of ${charName}`);

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandRememberAll(namedArgs, charName) {
    if (!isActive()) return;
    if (charName.length == 0) return;

    const {chat: chat_messages} = context();
    const char = findCharacter(charName)?.avatar;

    if (!char) return toastr.error(`Character name provided for /presenceRemember doesn't exist within the character list`, Presence.extensionName);

    const charMessages = chat_messages.map((m, i) => ({ id: i, present: m.present ?? [] })).filter((m) => !m.present.includes(char));

    for (const charMes of charMessages) {
        chat_messages[charMes.id].present = chat_messages[charMes.id].present || [];
        chat_messages[charMes.id].present.push(char);
    }

    log(`Added all messages to the memory of ${charName}`);

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandReplace({ name = '', replace = '', forget = true, forceName = false } = {}, message_id) {
    if (!isActive()) return;

    const {chat: chat_messages} = context();
    const characterName = String(name).trim();
    const replaceName = String(replace).trim();
    const doForget = String(forget).trim().toLowerCase() === 'true';
    const messageRange = stringToRange(message_id, 0, chat_messages.length - 1);
    const messageId = messageRange?.start;

    if (!characterName.length || !replaceName.length) return toastr.warning(t`Character name or replacer are not valid`, Presence.extensionName);
    if (messageRange === null) return toastr.warning(t`ID range provided for /presenceReplace is invalid`, Presence.extensionName);

    const character = forceName ? characterName : findCharacter(characterName)?.avatar;
    const replacer = findCharacter(replaceName)?.avatar;

    if (!character || !replacer) {
        toastr.error(`Character or replacer not found - check the console for more details`, Presence.extensionName);
        return warn(`Character or replacer not found - name=${character} replace=${replacer}`);
    }

    log(`/presenceReplace name="${character}" replace="${replacer}"`, {name, replace, message_id});

    const matchCharacter = function(character, match, equal = true) {
        if (!equal) return forceName ? sanitizeCharID(match) !== sanitizeCharID(character) : match !== character;
        return forceName ? sanitizeCharID(match) === sanitizeCharID(character) : match === character;
    }

    if (messageRange.start === messageRange.end) {
        const mess = chat_messages[messageId];
        mess.present = mess.present || [];

        const isPresent = mess.present.some((ch_name) => matchCharacter(character, ch_name));
        const isReplacerPresent = mess.present.some((ch_name) => ch_name === replacer);

        if (isPresent && !isReplacerPresent) mess.present.push(replacer);
        if (isPresent && doForget) mess.present = mess.present.filter((ch_name) => matchCharacter(character, ch_name, false));

        log(`Moved messages from ${characterName} to ${replaceName} (forget=${doForget})`);

        saveChatDebounced();
        return await addPresenceTrackerToMessages(true);
    }

    let messagesToProcess = chat_messages.slice(messageRange.start, messageRange.end + 1);

    if (messagesToProcess.length < 1)
        messagesToProcess = chat_messages;

    for (const mess of messagesToProcess) {
        mess.present = mess.present || [];

        const isPresent = mess.present.some((ch_name) => matchCharacter(character, ch_name));
        const isReplacerPresent = mess.present.some((ch_name) => ch_name === replacer);

        if (isPresent && !isReplacerPresent) mess.present.push(replacer);
        if (isPresent && doForget) mess.present = mess.present.filter((ch_name) => matchCharacter(character, ch_name, false));
    }

    log(`Moved messages from ${characterName} to ${replaceName} (forget=${doForget})`, {messagesToProcess});

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandCopy({ source_index = '', target_index = '' } = {}) {
    if (!isActive()) return;

    const sourceIndex = Number(source_index.trim());
    const targetIndex = Number(target_index.trim());

    if (isNaN(sourceIndex)) return toastr.warning(t`source_index is not valid`, Presence.extensionName);
    if (isNaN(targetIndex)) return toastr.warning(t`target_index is not valid`, Presence.extensionName);
    if (sourceIndex === targetIndex) return;

    const {chat} = context();

    const sourceMess = chat[sourceIndex];
    const targetMess = chat[targetIndex];

    if (!sourceMess) return toastr.warning(t`Source mess=#${sourceIndex} was not found`, Presence.extensionName);
    if (!targetMess) return toastr.warning(t`Target mess=#${targetIndex} was not found`, Presence.extensionName);

    targetMess.present = getUniqueArray([
        ...targetMess.present ?? [],
        ...sourceMess.present ?? []
    ]);

    log(`/presenceCopy source_index="${sourceIndex}" target_index="${targetIndex}"`, {source_index: source_index, target_index: target_index});
    log(`Copied the tracker from mess=#${sourceIndex} into mess=#${targetIndex}`);

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandLockHiddenMessages({ name = '', unlock = false } = {}, message_id = '') {
    if (!isActive()) return;

    const {chat: chat_messages} = context();
    const characterName = String(name).trim();
    const doLock = String(unlock).trim().toLowerCase() !== 'true';
    const messageRange = stringToRange(message_id, 0, chat_messages.length - 1) || getDefaultIDRange(chat_messages);
    const messageId = messageRange?.start;
    let messagesToProcess = [];

    if (messageRange === null)
        return toastr.warning(t`ID range provided for /presenceLockHiddenMessages is invalid`, Presence.extensionName);

    if (messageRange.start === messageRange.end) {
        const mess = chat_messages[messageId];

        if (characterName !== '' && mess.name !== characterName) return;
        if (!mess.is_system) return;

        mess.presence_manually_hidden = doLock;
        return saveChatDebounced();
    }

    messagesToProcess = chat_messages.slice(messageRange.start, messageRange.end + 1);

    if (messagesToProcess.length < 1)
        messagesToProcess = chat_messages;

    for (const mess of messagesToProcess) {
        if (characterName !== '' && mess.name !== characterName) continue;
        if (!mess.is_system) continue;

        mess.presence_manually_hidden = doLock;
    }

    saveChatDebounced();
};

async function commandForceAllPresent(namedArgs, message_id) {
    if (!isActive()) return;

    const {chat: chat_messages} = context();
    const members = getCurrentParticipants().members || [];
    const messageRange = stringToRange(message_id, 0, chat_messages.length - 1);
    const messageId = messageRange?.start;

    if (messageRange === null)
        return toastr.warning(t`ID range provided for /presenceForceAllPresent is invalid`, Presence.extensionName);

    if (messageId !== 0 && !messageId) {
        for(const message of chat_messages) message?.present?.push(...members);

        saveChatDebounced();
        await addPresenceTrackerToMessages(true);
        return;
    }

    if (messageRange.start === messageRange.end) {
        if (chat_messages[messageId] === undefined)
            return toastr.error(`Message ID provided for /presenceForceAllPresent doesn't exist within the chat`, Presence.extensionName);

        chat_messages[messageId]?.present?.push(...members);

        saveChatDebounced();
        await addPresenceTrackerToMessages(true);
        return;
    }

    for (let messageId = messageRange.start; messageId <= messageRange.end; messageId++) {
        chat_messages[messageId]?.present?.push(...members);
    }

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

async function commandForceNonePresent(namedArgs, message_id) {
    if (!isActive()) return;

    const {chat: chat_messages} = context();
    const messageRange = stringToRange(message_id, 0, chat_messages.length - 1);
    const messageId = messageRange?.start;

    if (messageRange === null)
        return toastr.warning(t`ID range provided for /presenceForceNonePresent is invalid`, Presence.extensionName);

    if (messageId !== 0 && !messageId) {
        for(const message of chat_messages) message.present = [];

        saveChatDebounced();
        await addPresenceTrackerToMessages(true);
        return;
    }

    if (messageRange.start === messageRange.end) {
        if (chat_messages[messageId] === undefined)
            return toastr.error(`Message ID provided for /presenceForceNonePresent doesn't exist within the chat`);

        chat_messages[messageId].present = [];

        saveChatDebounced();
        await addPresenceTrackerToMessages(true);
        return;
    }

    for (let messageId = messageRange.start; messageId <= messageRange.end; messageId++) {
        chat_messages[messageId].present = [];
    }

    saveChatDebounced();
    await addPresenceTrackerToMessages(true);
};

// * MARK:Init Commands

export function initialize() {
    const {
        SlashCommand,
        SlashCommandParser,
        SlashCommandArgument,
        SlashCommandNamedArgument,
        ARGUMENT_TYPE,
    } = context();

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceForget',
            callback: async (args, value) => {
                if (!value) {
                    warn(`No message ID or ID range provided for /presenceForget`);
                    toastr.error(`No message ID or ID range provided for /presenceForget`, Presence.extensionName);
                    return;
                }
                await commandForget(args, value);
                return "";
            },
            namedArgumentList: [
                SlashCommandNamedArgument.fromProps({
                    name: 'name',
                    description: 'Character name - or unique character identifier (avatar key)',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: true,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
            ],
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'message index (starts with 0) or range - i.e.: 10 or 5-18',
                    typeList: [ARGUMENT_TYPE.NUMBER, ARGUMENT_TYPE.RANGE],
                    isRequired: true,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Removes messages of specified index or range from the memory of a character.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceForget name=John 0-9</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceForgetAll',
            callback: async (args, value) => {
                if (!value) {
                    warn(`No character name provided for /presenceForgetAll command`);
                    return;
                }
                value = String(value).trim();
                await commandForgetAll(args, value);
                return '';
            },
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'Character name - or unique character identifier (avatar key)',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: true,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
            ],
            helpString: `
            <div>
                Wipes the memory of a character.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceForgetAll John</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceRemember',
            callback: async (args, value) => {
                if (!value) {
                    warn(`No message ID or ID range provided for /presenceRemember`);
                    toastr.error(`No message ID or ID range provided for /presenceRemember`, Presence.extensionName);
                    return;
                }
                await commandRemember(args, value);
                return '';
            },
            namedArgumentList: [
                SlashCommandNamedArgument.fromProps({
                    name: 'name',
                    description: 'Character name - or unique character identifier (avatar key)',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: true,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
            ],
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'message index (starts with 0) or range - i.e.: 10 or 5-18',
                    typeList: [ARGUMENT_TYPE.NUMBER, ARGUMENT_TYPE.RANGE],
                    isRequired: true,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Adds messages of specified index or range to the memory of a character.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceRemember name=John 0-9</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceRememberAll',
            callback: async (args, value) => {
                if (!value) {
                    warn(`No character name provided for /presenceRememberAll command`);
                    return;
                }
                value = String(value).trim();
                await commandRememberAll(args, value);
                return '';
            },
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'name',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: true,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
            ],
            helpString: `
            <div>
                Adds all messages to the memory of a character.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceRememberAll John</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceReplace',
            callback: async (/** @type {object} */args, value) => {
                await commandReplace(args, value);
                return '';
            },
            namedArgumentList: [
                SlashCommandNamedArgument.fromProps({
                    name: 'name',
                    description: 'Character name - or unique character identifier (avatar key) of the character to be replaced',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: true,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
                SlashCommandNamedArgument.fromProps({
                    name: 'replace',
                    description: 'Character name - or unique character identifier (avatar key) of the replacement',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: true,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
                SlashCommandNamedArgument.fromProps({
                    name: 'forget',
                    description: 'Make the original character forget the messages - true by default',
                    typeList: [ARGUMENT_TYPE.BOOLEAN],
                    isRequired: false,
                    enumList: ENUMS_PROVIDER.boolean,
                }),
                SlashCommandNamedArgument.fromProps({
                    name: 'forceName',
                    description: 'Skip checking if <code>name</code> is a valid character identifier - Used to move presence history from a character that no longer exists',
                    typeList: [ARGUMENT_TYPE.BOOLEAN],
                    isRequired: false,
                    enumList: ENUMS_PROVIDER.boolean,
                }),
            ],
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'Message index or range (10-34) - If not provided, all messages will be processed',
                    typeList: [ARGUMENT_TYPE.NUMBER, ARGUMENT_TYPE.RANGE],
                    isRequired: false,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Transfers the messages from the memory of a character to another. Set <code>forget=false</code> to keep the original messages in the first character's memory.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceReplace name=Alice replace=Bob</code></pre>
                    </li>
                    <li>
                        <pre><code>/presenceReplace name=Alice replace=Bob forget=false</code></pre>
                    </li>
                    <li>
                        <pre><code>/presenceReplace name=Alice replace=Bob forget=false 10-50</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceCopy',
            callback: async (/** @type {object} */args) => {
                await commandCopy(args);
                return '';
            },
            namedArgumentList: [
                SlashCommandNamedArgument.fromProps({
                    name: 'source_index',
                    description: 'ID of the massage with the Tracker you want to copy',
                    typeList: [ARGUMENT_TYPE.NUMBER],
                    isRequired: true,
                    enumProvider: commonEnumProviders.messages(),
                }),
                SlashCommandNamedArgument.fromProps({
                    name: 'target_index',
                    description: 'ID of the message where you will paste the copied Tracker',
                    typeList: [ARGUMENT_TYPE.NUMBER],
                    isRequired: true,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Copy the Tracker of a message and paste it on another one - it uses message indexes. The original tracker is not replaced/deleted.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceCopy source_index=2 target_index=80</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceLockHiddenMessages',
            callback: async (/** @type {object} */args, /** @type {string} */value) => {
                await commandLockHiddenMessages(args, value);
                return '';
            },
            namedArgumentList: [
                SlashCommandNamedArgument.fromProps({
                    name: 'name',
                    description: 'Character or Persona name - Filter messages by group member or persona',
                    typeList: [ARGUMENT_TYPE.STRING],
                    defaultValue: '',
                    isRequired: false,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
                SlashCommandNamedArgument.fromProps({
                    name: 'unlock',
                    description: 'If <code>true</code> it will unlock messages instead - <code>false</code> by default',
                    typeList: [ARGUMENT_TYPE.BOOLEAN],
                    defaultValue: 'false',
                    isRequired: false,
                    enumList: ENUMS_PROVIDER.boolean,
                }),
            ],
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'Message index or range (10-34) - If not provided, all messages will be processed',
                    typeList: [ARGUMENT_TYPE.NUMBER, ARGUMENT_TYPE.RANGE],
                    defaultValue: '',
                    isRequired: false,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Lock hidden messages in the chat. Locked messages won't be unhidden by the extension in future generations unless the user unlocks them manually, or using this command with the parameter unlock set to <code>false</code>.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceLockHiddenMessages</code><small>- To lock all</small></pre>
                    </li>
                    <li>
                        <pre><code>/presenceLockHiddenMessages name="Ada"</code><small>- To filter by name</small></pre>
                    </li>
                    <li>
                        <pre><code>/presenceLockHiddenMessages 10-34</code><small>- To filter by a message range</small></pre>
                    </li>
                    <li>
                        <pre><code>/presenceLockHiddenMessages unlock=true 10-34</code><small>- To unlock messages and allow the extension to unhide them</small></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceForceAllPresent',
            callback: async (args, value) => {
                await commandForceAllPresent(args, value);
                return '';
            },
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'message index (starts with 0) or range - i.e.: 10 or 5-18',
                    typeList: [ARGUMENT_TYPE.NUMBER, ARGUMENT_TYPE.RANGE],
                    isRequired: true,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Makes all characters remember EVERYTHING - IRREVERSIBLY.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceForceAllPresent 0-9</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceForceNonePresent',
            callback: async (args, value) => {
                await commandForceNonePresent(args, value);
                return '';
            },
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'message index (starts with 0) or range - i.e.: 10 or 5-18',
                    typeList: [ARGUMENT_TYPE.NUMBER, ARGUMENT_TYPE.RANGE],
                    isRequired: true,
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            helpString: `
            <div>
                Makes all characters forget EVERYTHING - IRREVERSIBLY.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceForceNonePresent 0-9</code></pre>
                    </li>
                </ul>
            </div>`,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceUpdateChatTrackers',
            callback: async function () {
                await addPresenceTrackerToMessages(false);
                return '';
            },
            helpString: `
            <div>
                Updates the UI of presence trackers on all messages that are missing them.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceUpdateChatTrackers</code></pre>
                    </li>
                </ul>
            </div>
            `,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceMinChatMessage',
            callback(args, messageID) {
                if (!messageID) return String(extensionSettings.minMessageDisplay || 0);

                const parsedMessageID = Number(messageID || 0);
                const newMinID = Math.max(0, parsedMessageID);

                $(`#${htmlPrefix}-min-message-display`)
                    .val(newMinID)
                    .trigger('input');

                return String(newMinID);
            },
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'Message ID (starts from zero)',
                    isRequired: false,
                    typeList: [ARGUMENT_TYPE.NUMBER],
                    enumProvider: commonEnumProviders.messages(),
                }),
            ],
            returns: 'Message ID',
            helpString: `
            <div>
                Sets a minimum message to allow to be seen by characters. Including the selected ID, all messages after will be shown. Previous messages will be hidden even if the active character is present. If no ID is provided, it returns the current minimum message ID.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceMinChatMessage 10</code></pre>
                    </li>
                </ul>
            </div>
            `,
        })
    );

    SlashCommandParser.addCommandObject(
        SlashCommand.fromProps({
            name: 'presenceHideChat',
            callback(args, character_id) {
                if (typeof character_id !== 'string') return '';

                try {
                    const {show} = args;
                    const characterID = String(character_id);
                    const showMessages = isTrueBoolean(String(show));

                    if (showMessages) toggleVisibilityAllMessages(true);
                    if (!characterID || showMessages) return '';

                    const character = findCharacter(characterID);

                    if (!character?.avatar) return '';

                    onGroupMemberDrafted('quiet', '', {overrideId: character.avatar});
                } catch (error) {
                    Presence.error(error);
                } finally {
                    return '';
                }
            },
            namedArgumentList: [
                SlashCommandNamedArgument.fromProps({
                    name: 'show',
                    description: 'If <code>true</code> it will unhide messages instead - <code>false</code> by default',
                    typeList: [ARGUMENT_TYPE.BOOLEAN],
                    defaultValue: 'false',
                    isRequired: false,
                    enumList: ENUMS_PROVIDER.boolean,
                }),
            ],
            unnamedArgumentList: [
                SlashCommandArgument.fromProps({
                    description: 'Character name or avatar',
                    typeList: [ARGUMENT_TYPE.STRING],
                    isRequired: false,
                    enumProvider: ENUMS_PROVIDER.entities,
                }),
            ],
            returns: 'void',
            helpString: `
            <div>
                By default, it will hide messages simulating the generation of a chat message. If no character name is provided, <code>{{char}}</code> will be used. If <code>show</code> is set to <code>true</code>, a name won't be required and it will unhide all messages instead. This will not affect the state of messages locked by <code>/presenceLockHiddenMessages</code>.
            </div>
            <div>
                <strong>Example:</strong>
                <ul>
                    <li>
                        <pre><code>/presenceHideChat Bill</code></pre>
                        <small>All messages were Bill wasn't present are hidden</small>
                    </li>
                    <li>
                        <pre><code>/presenceHideChat show=true</code></pre>
                        <small>All messages will be unhidden</small>
                    </li>
                </ul>
            </div>
            `,
        })
    );
}
