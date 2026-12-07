// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title AttendanceRegistry
 * @notice Tamper-evident on-chain registry for attendance record hashes.
 * @dev Stores only bytes32 SHA-256 content hashes (no employee PII) alongside
 *      block timestamps and authorized recorder addresses.
 */
contract AttendanceRegistry {
    struct AttendanceAnchor {
        bytes32 recordHash;
        uint64 timestamp;
        address recorder;
        bool exists;
    }

    address public owner;
    uint256 public totalAnchored;

    mapping(address => bool) public authorizedRecorders;
    mapping(bytes32 => AttendanceAnchor) private anchors;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event RecorderUpdated(address indexed recorder, bool authorized);
    event AttendanceAnchored(
        bytes32 indexed recordHash,
        address indexed recorder,
        uint64 timestamp
    );

    error NotOwner();
    error NotAuthorizedRecorder();
    error ZeroAddress();
    error InvalidHash();
    error AlreadyAnchored(bytes32 recordHash);
    error BatchTooLarge(uint256 provided, uint256 maxAllowed);

    uint256 public constant MAX_BATCH_SIZE = 100;

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyRecorder() {
        if (!authorizedRecorders[msg.sender] && msg.sender != owner) {
            revert NotAuthorizedRecorder();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        authorizedRecorders[msg.sender] = true;
        emit OwnershipTransferred(address(0), msg.sender);
        emit RecorderUpdated(msg.sender, true);
    }

    /**
     * @notice Authorize or revoke a backend wallet address allowed to anchor records.
     */
    function setRecorder(address recorder, bool authorized) external onlyOwner {
        if (recorder == address(0)) revert ZeroAddress();
        authorizedRecorders[recorder] = authorized;
        emit RecorderUpdated(recorder, authorized);
    }

    /**
     * @notice Transfer contract administration to a new owner address.
     */
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        address previousOwner = owner;
        owner = newOwner;
        authorizedRecorders[newOwner] = true;
        emit OwnershipTransferred(previousOwner, newOwner);
        emit RecorderUpdated(newOwner, true);
    }

    /**
     * @notice Anchor a single attendance SHA-256 hash on-chain.
     */
    function recordAttendance(bytes32 recordHash) external onlyRecorder {
        if (recordHash == bytes32(0)) revert InvalidHash();
        if (anchors[recordHash].exists) revert AlreadyAnchored(recordHash);

        uint64 anchoredAt = uint64(block.timestamp);
        anchors[recordHash] = AttendanceAnchor({
            recordHash: recordHash,
            timestamp: anchoredAt,
            recorder: msg.sender,
            exists: true
        });

        unchecked {
            totalAnchored += 1;
        }

        emit AttendanceAnchored(recordHash, msg.sender, anchoredAt);
    }

    /**
     * @notice Anchor a batch of attendance SHA-256 hashes in one transaction.
     */
    function batchRecordAttendance(bytes32[] calldata recordHashes) external onlyRecorder {
        uint256 count = recordHashes.length;
        if (count > MAX_BATCH_SIZE) revert BatchTooLarge(count, MAX_BATCH_SIZE);

        uint64 anchoredAt = uint64(block.timestamp);
        for (uint256 i = 0; i < count; ) {
            bytes32 h = recordHashes[i];
            if (h == bytes32(0)) revert InvalidHash();
            if (!anchors[h].exists) {
                anchors[h] = AttendanceAnchor({
                    recordHash: h,
                    timestamp: anchoredAt,
                    recorder: msg.sender,
                    exists: true
                });
                unchecked {
                    totalAnchored += 1;
                }
                emit AttendanceAnchored(h, msg.sender, anchoredAt);
            }
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Publicly verify whether an attendance hash was anchored on-chain.
     */
    function verifyAttendance(bytes32 recordHash)
        external
        view
        returns (bool anchored, uint64 timestamp, address recorder)
    {
        AttendanceAnchor storage entry = anchors[recordHash];
        return (entry.exists, entry.timestamp, entry.recorder);
    }
}
