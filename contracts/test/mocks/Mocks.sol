// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

contract MockERC20 {
    string public symbol;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(string memory s) {
        symbol = s;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external virtual returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) public virtual returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

/// @dev USDT-style token: transfer functions return nothing.
contract NoReturnToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external {
        allowance[msg.sender][spender] = amount;
    }

    function transfer(address to, uint256 amount) external {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }

    function transferFrom(address from, address to, uint256 amount) external {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

interface IIntentRouterLike {
    struct Swap {
        address tokenIn;
        uint256 amountIn;
        address tokenOut;
        uint256 minAmountOut;
        address recipient;
    }

    function execute(Swap calldata s, bytes calldata commands, bytes[] calldata inputs, uint256 deadline)
        external
        payable
        returns (uint256);
}

/// @dev Re-enters IntentRouter from inside transferFrom.
contract ReentrantToken is MockERC20 {
    address public target;

    constructor() MockERC20("EVIL") {}

    function setTarget(address t) external {
        target = t;
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        if (target != address(0)) {
            bytes[] memory none = new bytes[](0);
            IIntentRouterLike(target).execute(
                IIntentRouterLike.Swap(address(this), 1, address(0), 0, from), "", none, block.timestamp
            );
        }
        return super.transferFrom(from, to, amount);
    }
}

/**
 * @dev Stand-in for the Universal Router. inputs[0] encodes one "swap":
 *      (tokenIn, spend, tokenOut, pay, payTo, refund)
 *      - requires it already holds `spend` of tokenIn (the forwarder pays first),
 *      - pays `pay` of tokenOut to payTo (address(1) = MSG_SENDER, like ActionConstants.MSG_SENDER),
 *      - sends `refund` of tokenIn back to msg.sender (leftover sweep).
 */
contract MockUniversalRouter {
    address internal constant MSG_SENDER = address(1);

    uint256 public calls;
    bytes public lastCommands;

    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable {
        require(block.timestamp <= deadline, "TransactionDeadlinePassed");
        calls++;
        lastCommands = commands;
        (address tokenIn, uint256 spend, address tokenOut, uint256 pay, address payTo, uint256 refund) =
            abi.decode(inputs[0], (address, uint256, address, uint256, address, uint256));
        if (payTo == MSG_SENDER) payTo = msg.sender;

        if (tokenIn == address(0)) require(msg.value >= spend, "not paid");
        else require(MockERC20(tokenIn).balanceOf(address(this)) >= spend, "not paid");

        if (tokenOut == address(0)) {
            (bool ok,) = payTo.call{value: pay}("");
            require(ok, "eth out");
        } else {
            MockERC20(tokenOut).mint(payTo, pay);
        }

        if (refund > 0) {
            if (tokenIn == address(0)) {
                (bool ok,) = msg.sender.call{value: refund}("");
                require(ok, "eth refund");
            } else {
                MockERC20(tokenIn).transfer(msg.sender, refund);
            }
        }
    }

    receive() external payable {}
}
