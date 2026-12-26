// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Minimal surface of the Uniswap Universal Router used by IntentRouter.
interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IERC20Minimal {
    function balanceOf(address) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title IntentRouter
/// @notice On-path forwarder for agent swaps. Every call is forwarded, unchanged, to one immutable
///         Uniswap Universal Router. IntentRouter adds three guarantees on top of the router's own checks:
///           1. the recipient's balance of `tokenOut` must grow by at least `minAmountOut` (checked here,
///              independently of whatever the calldata encodes),
///           2. outputs the router sends back to this contract are forwarded to the recipient, and
///           3. unspent input is refunded to the caller in the same transaction.
///         It has no owner, no fees, no upgrade path and holds no funds between transactions.
///
/// @dev    Input is paid to the router *before* `execute`, so router commands must spend from the
///         router's own balance (`payerIsUser = false`). Native-ETH input works with standard calldata
///         (WRAP_ETH already spends the router's balance). ERC20 input needs calldata built with
///         `payerIsUser = false` — Permit2 user-signature flows cannot pass through any forwarder.
///         Never send tokens to this contract directly: anything it holds is swept to the next caller.
contract IntentRouter {
    /// @dev `tokenIn` / `tokenOut` value meaning native ETH.
    address internal constant NATIVE = address(0);

    IUniversalRouter public immutable UNIVERSAL_ROUTER;

    uint256 private _locked = 1;

    struct Swap {
        address tokenIn; // address(0) for native ETH
        uint256 amountIn;
        address tokenOut; // address(0) for native ETH
        uint256 minAmountOut;
        address recipient;
    }

    event RoutedSwap(
        address indexed sender,
        address indexed recipient,
        address indexed tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut
    );

    error InvalidRouter();
    error InvalidRecipient();
    error SameToken();
    error ZeroAmount();
    error WrongValue();
    error InsufficientOutput(uint256 received, uint256 minimum);
    error UnexpectedNative();
    error Reentrancy();
    error TransferFailed();

    constructor(address universalRouter) {
        if (universalRouter.code.length == 0) revert InvalidRouter();
        UNIVERSAL_ROUTER = IUniversalRouter(universalRouter);
    }

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    /// @notice Forward a swap to the Universal Router and enforce the outcome.
    /// @param s        What the caller expects: input paid, output token, minimum received, recipient.
    /// @param commands Universal Router command bytes, forwarded unchanged.
    /// @param inputs   Universal Router command inputs, forwarded unchanged.
    /// @param deadline Universal Router deadline, forwarded unchanged.
    /// @return amountOut Amount of `tokenOut` the recipient actually received.
    function execute(Swap calldata s, bytes calldata commands, bytes[] calldata inputs, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256 amountOut)
    {
        if (s.recipient == address(0) || s.recipient == address(this) || s.recipient == address(UNIVERSAL_ROUTER)) {
            revert InvalidRecipient();
        }
        if (s.tokenIn == s.tokenOut) revert SameToken();
        if (s.amountIn == 0) revert ZeroAmount();

        if (s.tokenIn == NATIVE) {
            if (msg.value != s.amountIn) revert WrongValue();
        } else {
            if (msg.value != 0) revert WrongValue();
            // Pay the router directly; commands spend from its balance (payerIsUser = false).
            _safeTransferFrom(s.tokenIn, msg.sender, address(UNIVERSAL_ROUTER), s.amountIn);
        }

        uint256 before = _balanceOf(s.tokenOut, s.recipient);

        UNIVERSAL_ROUTER.execute{value: msg.value}(commands, inputs, deadline);

        // Outputs encoded as "MSG_SENDER" land here: forward them. Refund any unspent input.
        _sweep(s.tokenOut, s.recipient);
        _sweep(s.tokenIn, msg.sender);

        amountOut = _balanceOf(s.tokenOut, s.recipient) - before;
        if (amountOut < s.minAmountOut) revert InsufficientOutput(amountOut, s.minAmountOut);

        emit RoutedSwap(msg.sender, s.recipient, s.tokenIn, s.tokenOut, s.amountIn, amountOut);
    }

    /// @dev Only the router may send ETH here (unwrapped output or refunds). Blocks accidental deposits.
    receive() external payable {
        if (msg.sender != address(UNIVERSAL_ROUTER)) revert UnexpectedNative();
    }

    function _balanceOf(address token, address account) private view returns (uint256) {
        return token == NATIVE ? account.balance : IERC20Minimal(token).balanceOf(account);
    }

    function _sweep(address token, address to) private {
        if (token == NATIVE) {
            uint256 bal = address(this).balance;
            if (bal > 0) {
                (bool ok,) = to.call{value: bal}("");
                if (!ok) revert TransferFailed();
            }
        } else {
            uint256 bal = IERC20Minimal(token).balanceOf(address(this));
            if (bal > 0) _safeTransfer(token, to, bal);
        }
    }

    /// @dev Tolerates tokens that return nothing (USDT-style) as well as `bool`.
    function _safeTransfer(address token, address to, uint256 amount) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20Minimal.transfer, (to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool))) || (ret.length == 0 && token.code.length == 0)) {
            revert TransferFailed();
        }
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeCall(IERC20Minimal.transferFrom, (from, to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool))) || (ret.length == 0 && token.code.length == 0)) {
            revert TransferFailed();
        }
    }
}
